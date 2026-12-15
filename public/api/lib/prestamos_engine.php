<?php
/**
 * Motor financiero puro y escalable para la línea de negocio de préstamos de Boxwill.
 * Soporta:
 * - Periodicidades: mensual, quincenal, semanal
 * - Modalidades: amortizacion (francesa), solo_interes (rotativo/bullet interés), pago_unico
 * - Comisiones diferidas en cuota o descontadas al desembolso
 * - Mora legal configurable (1.5x corriente por defecto, Art. 884 C.Co.) + días de gracia
 * - Prelación de pagos (mora -> interés/comisión -> capital) y abonos extraordinarios a capital
 * - Compra / cesión de cartera con cálculo de ROI del holding sobre valor adquirido
 * - Comparador financiero: otorgar Personal (100%) vs Holding (Boxwill)
 */

if (basename(__FILE__) === basename($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    http_response_code(403);
    exit('Acceso directo denegado');
}

const PV_DIAS_SIN_INTERES_DEFAULT = 10;
const PV_DIAS_COMERCIALES_MES = 30;
const PV_DIAS_GRACIA_DEFAULT = 5;
const PV_IBC_EA_DEFAULT = 19.51;
const PV_USURA_EA_DEFAULT = 29.27;
const PV_CIVIL_EA_DEFAULT = 6.00;

function pvParseDate(?string $value): DateTimeImmutable {
    $clean = $value ? substr(trim($value), 0, 10) : date('Y-m-d');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $clean)) {
        $clean = date('Y-m-d');
    }
    return new DateTimeImmutable($clean . ' 00:00:00');
}

function pvDiffDays(string $from, string $to): int {
    $start = pvParseDate($from);
    $end = pvParseDate($to);
    if ($end <= $start) {
        return 0;
    }
    return (int) $start->diff($end)->days;
}

function pvDiasPorPeriodicidad(string $periodicidad): int {
    return match ($periodicidad) {
        'semanal' => 7,
        'quincenal' => 15,
        default => 30,
    };
}

function pvAddPeriodo(string $fechaInicio, int $indicePeriodo, string $periodicidad = 'mensual'): string {
    $date = pvParseDate($fechaInicio);
    if ($indicePeriodo <= 0) {
        return $date->format('Y-m-d');
    }
    return match ($periodicidad) {
        'semanal' => $date->modify('+' . ($indicePeriodo * 7) . ' days')->format('Y-m-d'),
        'quincenal' => $date->modify('+' . ($indicePeriodo * 15) . ' days')->format('Y-m-d'),
        default => $date->modify('+' . $indicePeriodo . ' month')->format('Y-m-d'),
    };
}

/**
 * Convierte tasa mensual (%) a tasa efectiva del periodo según periodicidad.
 */
function pvTasaPeriodo(float $tasaMensual, string $periodicidad = 'mensual'): float {
    $t = max(0.0, $tasaMensual);
    return match ($periodicidad) {
        'semanal' => $t * (7.0 / PV_DIAS_COMERCIALES_MES),
        'quincenal' => $t * (15.0 / PV_DIAS_COMERCIALES_MES),
        default => $t,
    };
}

function pvCalcularTasaEA(float $tasaMensual): float {
    if ($tasaMensual <= 0) return 0.0;
    return round((pow(1 + ($tasaMensual / 100.0), 12) - 1) * 100.0, 2);
}

function pvEASimpleAMensual(float $tasaEA): float {
    if ($tasaEA <= 0) return 0.0;
    return round((pow(1 + ($tasaEA / 100.0), 1.0 / 12.0) - 1.0) * 100.0, 4);
}

function pvCalcularCuotaFija(float $monto, float $tasaPeriodoPct, int $numCuotas): float {
    $n = max(1, $numCuotas);
    if ($tasaPeriodoPct <= 0) {
        return $monto / $n;
    }
    $r = $tasaPeriodoPct / 100.0;
    return $monto * ($r * pow(1 + $r, $n)) / (pow(1 + $r, $n) - 1);
}

/**
 * Resuelve la tasa de mora mensual aplicable respetando siempre el techo legal de usura:
 * - Si se pactó tasa de mora: MIN(tasa_mora_pactada, tasa_usura_mensual)
 * - Si tasa corriente > 0: MIN(tasa_corriente * 1.5, tasa_usura_mensual)
 * - Si tasa corriente == 0: si hay pagaré usa techo comercial (usura); si es verbal/sin pagaré usa 6% E.A. civil
 */
function pvResolverTasaMora(array $prestamo, float $tasaUsuraEA = PV_USURA_EA_DEFAULT): float {
    $tasaUsuraMensual = pvEASimpleAMensual($tasaUsuraEA);
    $tasaCivilMensual = pvEASimpleAMensual(PV_CIVIL_EA_DEFAULT);

    if (isset($prestamo['tasa_mora_mensual']) && $prestamo['tasa_mora_mensual'] !== null && floatval($prestamo['tasa_mora_mensual']) > 0) {
        return min(round(floatval($prestamo['tasa_mora_mensual']), 4), $tasaUsuraMensual);
    }
    $tasaCorriente = floatval($prestamo['tasa_mensual'] ?? 0);
    if ($tasaCorriente > 0) {
        return min(round($tasaCorriente * 1.5, 4), $tasaUsuraMensual);
    }
    if (($prestamo['garantia_tipo'] ?? 'ninguna') === 'pagare') {
        return $tasaUsuraMensual;
    }
    return $tasaCivilMensual;
}

function pvCalcularInteresDevengado(
    array $prestamo,
    array $pagos,
    string $fechaCorte,
    float $saldoCapitalActual
): float {
    $fechaInicio = $prestamo['fecha_inicio'];
    $fechaBase = $fechaInicio;
    $saldoBase = max(0.0, floatval($prestamo['monto_original']));
    $pagosDetallados = [];
    $ultimoPagoLegacy = null;

    foreach ($pagos as $pago) {
        if (($pago['tipo_pago'] ?? 'cuota') === 'cesion_previa') {
            continue;
        }
        $desglose = floatval($pago['monto_capital'] ?? 0)
            + floatval($pago['monto_interes'] ?? 0)
            + floatval($pago['monto_mora'] ?? 0)
            + floatval($pago['monto_comision'] ?? 0);
        if ($desglose <= 0.009 && floatval($pago['monto'] ?? 0) > 0) {
            if ($ultimoPagoLegacy === null || $pago['fecha'] > $ultimoPagoLegacy) {
                $ultimoPagoLegacy = $pago['fecha'];
            }
        } else {
            $pagosDetallados[] = $pago;
        }
    }

    $esCarteraAdquirida = ($prestamo['tipo_origen'] ?? '') === 'compra_cartera'
        && !empty($prestamo['fecha_cesion']);
    $interesPendiente = 0.0;

    if ($esCarteraAdquirida) {
        $fechaBase = max($fechaInicio, substr($prestamo['fecha_cesion'], 0, 10));
        $interesPendiente = max(0.0, floatval($prestamo['interes_cesion'] ?? 0));
        if (isset($prestamo['capital_cedido']) && floatval($prestamo['capital_cedido']) > 0) {
            $saldoBase = floatval($prestamo['capital_cedido']);
        } else {
            $capitalPosterior = 0.0;
            foreach ($pagosDetallados as $pago) {
                if (($pago['fecha'] ?? '') >= $fechaBase) {
                    $capitalPosterior += max(0.0, floatval($pago['monto_capital'] ?? 0));
                }
            }
            $saldoBase = max(0.0, $saldoCapitalActual + $capitalPosterior);
        }
    } elseif ($ultimoPagoLegacy !== null) {
        $fechaBase = max($fechaInicio, $ultimoPagoLegacy);
        $capitalPosterior = 0.0;
        foreach ($pagosDetallados as $pago) {
            if (($pago['fecha'] ?? '') >= $fechaBase) {
                $capitalPosterior += max(0.0, floatval($pago['monto_capital'] ?? 0));
            }
        }
        $saldoBase = min(
            max(0.0, floatval($prestamo['monto_original'])),
            max(0.0, $saldoCapitalActual + $capitalPosterior)
        );
    }

    $saldo = $saldoBase;
    $cursor = $fechaBase;
    $tasaDiaria = max(0.0, floatval($prestamo['tasa_mensual'] ?? 0)) / 100.0 / PV_DIAS_COMERCIALES_MES;

    foreach ($pagosDetallados as $pago) {
        $fechaPago = $pago['fecha'] ?? $fechaBase;
        if ($fechaPago < $fechaBase || $fechaPago > $fechaCorte) {
            continue;
        }
        $interesPendiente += $saldo * $tasaDiaria * pvDiffDays($cursor, $fechaPago);
        $interesPendiente = max(0.0, $interesPendiente - max(0.0, floatval($pago['monto_interes'] ?? 0)));
        $saldo = max(0.0, $saldo - max(0.0, floatval($pago['monto_capital'] ?? 0)));
        $cursor = $fechaPago;
    }

    $interesPendiente += $saldo * $tasaDiaria * pvDiffDays($cursor, $fechaCorte);
    return round(max(0.0, $interesPendiente), 2);
}

/**
 * Construye tabla de amortización para modalidades con calendario definido ('amortizacion' o 'pago_unico').
 */
function pvConstruirTabla(
    float $monto,
    float $tasaMensual,
    int $numCuotas,
    string $fechaInicio,
    float $comision = 0.0,
    string $modalidad = 'amortizacion',
    string $periodicidad = 'mensual',
    string $comisionTipo = 'diferida'
): array {
    $n = max(1, $numCuotas);
    $tasaPeriodoPct = pvTasaPeriodo($tasaMensual, $periodicidad);
    $r = $tasaPeriodoPct / 100.0;
    $comisionDiferida = ($comisionTipo === 'descontada') ? 0.0 : max(0.0, $comision);

    if ($modalidad === 'pago_unico') {
        $fechaVenc = pvAddPeriodo($fechaInicio, $n, $periodicidad);
        $interesTotal = $r > 0 ? ($monto * (pow(1 + $r, $n) - 1)) : 0.0;
        $interesConComision = $interesTotal + $comisionDiferida;
        $cuotaUnica = $monto + $interesConComision;

        return [
            'cuota' => $cuotaUnica,
            'tabla' => [[
                'cuota_num' => 1,
                'fecha_vencimiento' => $fechaVenc,
                'cuota_total' => round($cuotaUnica, 2),
                'interes' => round($interesConComision, 2),
                'capital' => round($monto, 2),
                'saldo_restante' => 0.0,
            ]],
        ];
    }

    $cuotaBase = pvCalcularCuotaFija($monto, $tasaPeriodoPct, $n);
    $cuotaComision = $comisionDiferida / $n;
    $cuota = $cuotaBase + $cuotaComision;
    $saldo = $monto;
    $tabla = [];

    for ($i = 1; $i <= $n; $i++) {
        $interesBase = $saldo * $r;
        $interes = $interesBase + $cuotaComision;
        $capital = $cuota - $interes;
        if ($i === $n) {
            // Ajuste por redondeo en la última cuota
            $capital = $saldo;
            $cuotaItem = $capital + $interes;
            $saldo = 0.0;
        } else {
            $cuotaItem = $cuota;
            $saldo = max(0.0, $saldo - $capital);
        }
        $tabla[] = [
            'cuota_num' => $i,
            'fecha_vencimiento' => pvAddPeriodo($fechaInicio, $i, $periodicidad),
            'cuota_total' => round($cuotaItem, 2),
            'interes' => round($interes, 2),
            'capital' => round($capital, 2),
            'saldo_restante' => round($saldo, 2),
        ];
    }

    return ['cuota' => $cuota, 'tabla' => $tabla];
}

/**
 * Calcula el estado completo de un préstamo a una fecha de corte, incluyendo:
 * - Desglose real de pagos (usando desglose guardado si existe, o simulación sobre tabla si es legacy)
 * - Soporte de abonos extraordinarios a capital (recalculando tabla restante)
 * - Soporte de modalidades 'amortizacion', 'solo_interes', 'pago_unico'
 * - Cálculo de liquidación anticipada, mora legal, periodo de gracia y aging bucket
 */
function pvCalcularEstadoPrestamo(array $prestamo, array $pagos, string $fechaCorte, float $tasaUsuraEA = PV_USURA_EA_DEFAULT): array {
    $monto = floatval($prestamo['monto_original']);
    $tasaMensual = floatval($prestamo['tasa_mensual'] ?? 0);
    $numCuotas = max(1, intval($prestamo['num_cuotas'] ?? 1));
    $fechaInicio = $prestamo['fecha_inicio'];
    $comision = floatval($prestamo['comision'] ?? 0);
    $comisionTipo = $prestamo['comision_tipo'] ?? 'diferida';
    $modalidad = $prestamo['modalidad'] ?? 'amortizacion';
    $periodicidad = $prestamo['periodicidad'] ?? 'mensual';
    $diasSinInteres = isset($prestamo['dias_sin_interes']) ? max(0, intval($prestamo['dias_sin_interes'])) : PV_DIAS_SIN_INTERES_DEFAULT;
    $diasGraciaMax = isset($prestamo['dias_gracia']) ? max(0, intval($prestamo['dias_gracia'])) : PV_DIAS_GRACIA_DEFAULT;
    $diasPeriodo = pvDiasPorPeriodicidad($periodicidad);
    $tasaPeriodoPct = pvTasaPeriodo($tasaMensual, $periodicidad);
    $rPeriodo = $tasaPeriodoPct / 100.0;

    $totalPagado = 0.0;
    $totalPagadoHolding = 0.0;
    $interesPagadoHolding = 0.0;
    $capitalPagadoHolding = 0.0;
    $capitalPagadoDesglose = 0.0;
    $interesPagadoDesglose = 0.0;
    $moraPagadaDesglose = 0.0;
    $comisionPagadaDesglose = 0.0;
    $abonosExtraCapital = 0.0;
    $pagosNormalizados = [];
    $todosConDesglose = !empty($pagos);
    $hayCesionPrevia = false;

    foreach ($pagos as $pago) {
        $m = max(0.0, floatval($pago['monto'] ?? 0));
        $totalPagado += $m;
        $cap = floatval($pago['monto_capital'] ?? 0);
        $int = floatval($pago['monto_interes'] ?? 0);
        $mor = floatval($pago['monto_mora'] ?? 0);
        $com = floatval($pago['monto_comision'] ?? 0);
        $tipoPago = $pago['tipo_pago'] ?? 'cuota';
        $montoAbonoExtra = max(
            max(0.0, floatval($pago['monto_abono_extra'] ?? 0)),
            $tipoPago === 'abono_capital' ? max(0.0, $cap > 0.0 ? $cap : $m) : 0.0
        );

        if (($cap + $int + $mor + $com) <= 0.009 && $m > 0) {
            $todosConDesglose = false;
        }
        $capitalPagadoDesglose += $cap;
        $interesPagadoDesglose += $int;
        $moraPagadaDesglose += $mor;
        $comisionPagadaDesglose += $com;
        if ($tipoPago === 'cesion_previa') {
            $hayCesionPrevia = true;
        } else {
            $totalPagadoHolding += $m;
            $capitalPagadoHolding += $cap;
            $interesPagadoHolding += ($int + $mor + $com);
        }
        $abonosExtraCapital += $montoAbonoExtra;
        $pagosNormalizados[] = $pago;
    }

    $capitalPagado = 0.0;
    $interesPagado = 0.0;
    $moraPagada = 0.0;
    $comisionPagada = 0.0;
    $cuotaActualIndex = 0;
    $abonoCuotaActual = 0.0;
    $tabla = [];
    $cuota = 0.0;

    if ($modalidad === 'solo_interes') {
        $saldo = $monto;
        $restante = $totalPagado;
        $i = 1;
        // Si los pagos ya tienen desglose explícito, respetamos el capital/interés/mora real cobrado
        if ($todosConDesglose && !empty($pagosNormalizados)) {
            $capitalPagado = min($monto, $capitalPagadoDesglose);
            $interesPagado = $interesPagadoDesglose;
            $moraPagada = $moraPagadaDesglose;
            $comisionPagada = $comisionPagadaDesglose;
            $saldo = max(0.0, $monto - $capitalPagado);

            // Reconstruir periodos vencidos hasta hoy o hasta saldar
            $cuotasGeneradas = 0;
            $saldoRef = $monto;
            $fechaCursor = $fechaInicio;
            $fechaEval = $fechaCorte ?: date('Y-m-d');
            // Contar periodos transcurridos
            while ($cuotasGeneradas < 120) {
                $nextFecha = pvAddPeriodo($fechaInicio, $cuotasGeneradas + 1, $periodicidad);
                if ($nextFecha > $fechaEval && $cuotasGeneradas > 0) {
                    break;
                }
                $cuotasGeneradas++;
                $intPeriodo = round($saldo * $rPeriodo, 2);
                $tabla[] = [
                    'cuota_num' => $cuotasGeneradas,
                    'fecha_vencimiento' => $nextFecha,
                    'cuota_total' => $intPeriodo,
                    'interes' => $intPeriodo,
                    'capital' => 0.0,
                    'saldo_restante' => round($saldo, 2),
                ];
                if ($saldo <= 0.009) break;
            }
            // Estimar cuántas cuotas de interés ya fueron cubiertas por el interés pagado
            $intAcum = 0.0;
            $cuotaActualIndex = 0;
            foreach ($tabla as $idx => $item) {
                $intAcum += $item['interes'];
                if ($interesPagado + 0.01 >= $intAcum && $item['interes'] > 0) {
                    $cuotaActualIndex = $idx + 1;
                } else {
                    $abonoCuotaActual = max(0.0, $interesPagado - ($intAcum - $item['interes']));
                    $cuotaActualIndex = $idx;
                    break;
                }
            }
            $cuota = round($saldo * $rPeriodo, 2);
            if ($saldo > 0.009) {
                $nextStart = count($tabla) + 1;
                for ($j = 0; $j < 6; $j++) {
                    $num = $nextStart + $j;
                    $intPeriodo = round($saldo * $rPeriodo, 2);
                    $tabla[] = [
                        'cuota_num' => $num,
                        'fecha_vencimiento' => pvAddPeriodo($fechaInicio, $num, $periodicidad),
                        'cuota_total' => $intPeriodo,
                        'interes' => $intPeriodo,
                        'capital' => 0.0,
                        'saldo_restante' => round($saldo, 2),
                    ];
                }
            }
        } else {
            // Simulación clásica para solo_interes
            while (($saldo > 0.001 || $restante > 0.001) && $i <= 240) {
                $interes = round($saldo * $rPeriodo, 2);
                $fecha = pvAddPeriodo($fechaInicio, $i, $periodicidad);
                if ($restante + 0.0001 >= $interes) {
                    $restante -= $interes;
                    $capPagado = min($saldo, $restante);
                    $restante -= $capPagado;
                    $saldo -= $capPagado;
                    $capitalPagado += $capPagado;
                    $interesPagado += $interes;
                    $tabla[] = [
                        'cuota_num' => $i,
                        'fecha_vencimiento' => $fecha,
                        'cuota_total' => $interes,
                        'interes' => $interes,
                        'capital' => round($capPagado, 2),
                        'saldo_restante' => round($saldo, 2),
                    ];
                    $i++;
                    if ($saldo <= 0.001) {
                        $cuotaActualIndex = $i - 1;
                        break;
                    }
                } else {
                    $interesPagado += $restante;
                    $abonoCuotaActual = $restante;
                    $restante = 0.0;
                    $tabla[] = [
                        'cuota_num' => $i,
                        'fecha_vencimiento' => $fecha,
                        'cuota_total' => $interes,
                        'interes' => $interes,
                        'capital' => 0.0,
                        'saldo_restante' => round($saldo, 2),
                    ];
                    $cuotaActualIndex = $i - 1;
                    break;
                }
            }
            $cuota = round($saldo * $rPeriodo, 2);
            if ($saldo > 0.001) {
                for ($j = 1; $j <= 6; $j++) {
                    $intRef = round($saldo * $rPeriodo, 2);
                    $tabla[] = [
                        'cuota_num' => $i,
                        'fecha_vencimiento' => pvAddPeriodo($fechaInicio, $i, $periodicidad),
                        'cuota_total' => $intRef,
                        'interes' => $intRef,
                        'capital' => 0.0,
                        'saldo_restante' => round($saldo, 2),
                    ];
                    $i++;
                }
            }
        }
    } else {
        // Modalidades 'amortizacion' o 'pago_unico'
        $resultadoTabla = pvConstruirTabla($monto, $tasaMensual, $numCuotas, $fechaInicio, $comision, $modalidad, $periodicidad, $comisionTipo);
        $cuota = $resultadoTabla['cuota'];
        $tabla = $resultadoTabla['tabla'];

        if ($todosConDesglose && !empty($pagosNormalizados)) {
            // Reconstruir aplicando pagos reales con prelación/desglose y soportando abono_capital
            $capitalPagado = min($monto, $capitalPagadoDesglose);
            $interesPagado = $interesPagadoDesglose;
            $moraPagada = $moraPagadaDesglose;
            $comisionPagada = $comisionPagadaDesglose;

            // Cuotas cubiertas según pagos no-abono_capital + reajuste si hubo abonos extraordinarios
            $pagadoACuotas = 0.0;
            $extraCap = 0.0;
            $estrategiaActiva = 'ninguna';
            foreach ($pagosNormalizados as $pg) {
                $extraPago = max(
                    max(0.0, floatval($pg['monto_abono_extra'] ?? 0)),
                    ($pg['tipo_pago'] ?? 'cuota') === 'abono_capital'
                        ? max(0.0, floatval($pg['monto_capital'] ?? 0) > 0.0
                            ? floatval($pg['monto_capital'])
                            : floatval($pg['monto']))
                        : 0.0
                );
                $extraCap += $extraPago;
                if ($extraPago > 0.01 && ($pg['estrategia_abono'] ?? 'ninguna') !== 'ninguna') {
                    $estrategiaActiva = $pg['estrategia_abono'];
                }
                $tipoPg = $pg['tipo_pago'] ?? 'cuota';
                $cuotaAplicada = floatval($pg['monto_cuota_aplicado'] ?? 0);
                if ($cuotaAplicada <= 0.01 && !in_array($tipoPg, ['abono_capital', 'liquidacion'], true)) {
                    $cuotaAplicada = floatval($pg['monto']) - floatval($pg['monto_mora'] ?? 0) - $extraPago;
                }
                $pagadoACuotas += max(
                    0.0,
                    $cuotaAplicada
                );
            }

            // Aplicar pagos ordinarios a la tabla
            $restante = $pagadoACuotas;
            foreach ($tabla as $idx => $cuotaItem) {
                $pendiente = floatval($cuotaItem['cuota_total']) - $abonoCuotaActual;
                if ($restante + 0.0001 >= $pendiente) {
                    $restante -= $pendiente;
                    $cuotaActualIndex = $idx + 1;
                    $abonoCuotaActual = 0.0;
                } else {
                    $abonoCuotaActual += $restante;
                    $restante = 0.0;
                    $cuotaActualIndex = $idx;
                    break;
                }
            }

            // Recalcular el saldo restante conservando las fechas de vencimiento originales.
            $saldoCapitalReal = max(0.0, $monto - $capitalPagado);
            $saldoTablaEnCorte = $cuotaActualIndex === 0
                ? $monto
                : (isset($tabla[$cuotaActualIndex - 1]) ? floatval($tabla[$cuotaActualIndex - 1]['saldo_restante']) : $saldoCapitalReal);
            $requiereReajuste = abs($saldoCapitalReal - $saldoTablaEnCorte) > 0.01;
            if (($extraCap > 0.01 || $requiereReajuste) && $saldoCapitalReal > 0.01 && $modalidad === 'amortizacion') {
                $cuotasRestantesOriginales = max(1, count($tabla) - $cuotaActualIndex);
                $nNuevas = $cuotasRestantesOriginales;
                if ($estrategiaActiva === 'reducir_plazo' && $cuota > 0) {
                    // Calcular cuántas cuotas faltan manteniendo el valor de la cuota original
                    if ($rPeriodo > 0) {
                        $ratio = ($saldoCapitalReal * $rPeriodo) / $cuota;
                        if ($ratio < 1.0) {
                            $nCalc = (int) ceil(-log(1.0 - $ratio) / log(1.0 + $rPeriodo));
                            $nNuevas = max(1, min($cuotasRestantesOriginales, $nCalc));
                        }
                    } else {
                        $nNuevas = max(1, (int) ceil($saldoCapitalReal / $cuota));
                    }
                }
                $tablaAntesReajuste = $tabla;
                $fechaReinicio = pvAddPeriodo($fechaInicio, $cuotaActualIndex, $periodicidad);
                $nuevaTablaRes = pvConstruirTabla($saldoCapitalReal, $tasaMensual, $nNuevas, $fechaReinicio, 0.0, 'amortizacion', $periodicidad, 'diferida');
                $prefijo = array_slice($tablaAntesReajuste, 0, $cuotaActualIndex);
                $sufijo = [];
                foreach ($nuevaTablaRes['tabla'] as $k => $row) {
                    $row['cuota_num'] = $cuotaActualIndex + $k + 1;
                    $sufijo[] = $row;
                }
                $tabla = array_merge($prefijo, $sufijo);
                $cuota = $nuevaTablaRes['cuota'];
                if (
                    isset($tabla[$cuotaActualIndex])
                    && $abonoCuotaActual + 0.01 >= floatval($tabla[$cuotaActualIndex]['cuota_total'])
                ) {
                    $cuotaActualIndex++;
                    $abonoCuotaActual = 0.0;
                    $nNuevas = max(1, $nNuevas - 1);
                    $fechaReinicio = pvAddPeriodo($fechaInicio, $cuotaActualIndex, $periodicidad);
                    $nuevaTablaRes = pvConstruirTabla($saldoCapitalReal, $tasaMensual, $nNuevas, $fechaReinicio, 0.0, 'amortizacion', $periodicidad, 'diferida');
                    $prefijo = array_slice($tablaAntesReajuste, 0, $cuotaActualIndex);
                    $sufijo = [];
                    foreach ($nuevaTablaRes['tabla'] as $k => $row) {
                        $row['cuota_num'] = $cuotaActualIndex + $k + 1;
                        $sufijo[] = $row;
                    }
                    $tabla = array_merge($prefijo, $sufijo);
                    $cuota = $nuevaTablaRes['cuota'];
                }
            }
        } else {
            // Mantener pagos legacy en la tabla y separar los abonos extra ya identificados.
            $extraCap = $abonosExtraCapital;
            $estrategiaActiva = 'ninguna';
            foreach ($pagosNormalizados as $pg) {
                $tipoPg = $pg['tipo_pago'] ?? 'cuota';
                $capitalExtraPg = max(
                    max(0.0, floatval($pg['monto_abono_extra'] ?? 0)),
                    $tipoPg === 'abono_capital'
                        ? max(0.0, floatval($pg['monto_capital'] ?? 0) > 0.0
                            ? floatval($pg['monto_capital'])
                            : floatval($pg['monto']))
                        : 0.0
                );
                if ($capitalExtraPg > 0.01 && ($pg['estrategia_abono'] ?? 'ninguna') !== 'ninguna') {
                    $estrategiaActiva = $pg['estrategia_abono'];
                }
            }
            $moraPagada = $moraPagadaDesglose;
            $comisionPagada = $comisionPagadaDesglose;
            $restante = max(0.0, $totalPagado - $extraCap - $moraPagada - $comisionPagada);
            foreach ($tabla as $index => $cuotaItem) {
                $pendienteCuota = floatval($cuotaItem['cuota_total']) - $abonoCuotaActual;
                if ($restante + 0.0001 >= $pendienteCuota) {
                    $pagoEnCuota = $abonoCuotaActual + $pendienteCuota;
                    $interesCubierto = min(floatval($cuotaItem['interes']), $pagoEnCuota);
                    $capitalCubierto = min(floatval($cuotaItem['capital']), max(0.0, $pagoEnCuota - floatval($cuotaItem['interes'])));
                    $interesPagado += $interesCubierto;
                    $capitalPagado += $capitalCubierto;
                    $restante -= $pendienteCuota;
                    $cuotaActualIndex = $index + 1;
                    $abonoCuotaActual = 0.0;
                } else {
                    $pagoEnCuota = $abonoCuotaActual + $restante;
                    $interesCubierto = min(floatval($cuotaItem['interes']), $pagoEnCuota);
                    $capitalCubierto = min(floatval($cuotaItem['capital']), max(0.0, $pagoEnCuota - floatval($cuotaItem['interes'])));
                    $interesPagado += $interesCubierto;
                    $capitalPagado += $capitalCubierto;
                    $abonoCuotaActual = $pagoEnCuota;
                    $restante = 0.0;
                    $cuotaActualIndex = $index;
                    break;
                }
            }

            $extraCap = min($extraCap, max(0.0, $monto - $capitalPagado));
            $saldoCapitalReal = max(0.0, $monto - $capitalPagado - $extraCap);
            $capitalPagado += $extraCap;
            if ($extraCap > 0.01 && $saldoCapitalReal > 0.01 && $modalidad === 'amortizacion') {
                $cuotasRestantesOriginales = max(1, count($tabla) - $cuotaActualIndex);
                $nNuevas = $cuotasRestantesOriginales;
                if ($estrategiaActiva === 'reducir_plazo' && $cuota > 0) {
                    if ($rPeriodo > 0) {
                        $ratio = ($saldoCapitalReal * $rPeriodo) / $cuota;
                        if ($ratio < 1.0) {
                            $nCalc = (int) ceil(-log(1.0 - $ratio) / log(1.0 + $rPeriodo));
                            $nNuevas = max(1, min($cuotasRestantesOriginales, $nCalc));
                        }
                    } else {
                        $nNuevas = max(1, min($cuotasRestantesOriginales, (int) ceil($saldoCapitalReal / $cuota)));
                    }
                }
                $fechaReinicio = pvAddPeriodo($fechaInicio, $cuotaActualIndex, $periodicidad);
                $nuevaTablaRes = pvConstruirTabla($saldoCapitalReal, $tasaMensual, $nNuevas, $fechaReinicio, 0.0, 'amortizacion', $periodicidad, 'diferida');
                $prefijo = array_slice($tabla, 0, $cuotaActualIndex);
                $sufijo = [];
                foreach ($nuevaTablaRes['tabla'] as $k => $row) {
                    $row['cuota_num'] = $cuotaActualIndex + $k + 1;
                    $sufijo[] = $row;
                }
                $tabla = array_merge($prefijo, $sufijo);
                $cuota = $nuevaTablaRes['cuota'];
                $abonoCuotaActual = 0.0;
            }
        }
    }

    $saldoCapital = max(0.0, $monto - $capitalPagado);
    $fechaEvaluacion = $fechaCorte ?: date('Y-m-d');
    $diasDesdeInicio = pvDiffDays($fechaInicio, $fechaEvaluacion);
    $proximaCuota = $saldoCapital <= 0.01 ? null : ($tabla[$cuotaActualIndex] ?? null);
    $pendienteCuota = $proximaCuota ? max(0.0, floatval($proximaCuota['cuota_total']) - $abonoCuotaActual) : 0.0;
    $inicioPeriodo = $cuotaActualIndex === 0 ? $fechaInicio : pvAddPeriodo($fechaInicio, $cuotaActualIndex, $periodicidad);
    $diasPeriodoActual = pvDiffDays($inicioPeriodo, $fechaEvaluacion);
    $saldoBaseCuota = $cuotaActualIndex === 0
        ? $monto
        : (isset($tabla[$cuotaActualIndex - 1]) ? floatval($tabla[$cuotaActualIndex - 1]['saldo_restante']) : $saldoCapital);
    $capitalPagadoPeriodo = max(0.0, $saldoBaseCuota - $saldoCapital);
    $interesCorrientePendiente = pvCalcularInteresDevengado($prestamo, $pagosNormalizados, $fechaEvaluacion, $saldoCapital);

    // Liquidación anticipada a la fecha de corte
    $comisionPorCobrar = ($comisionTipo === 'descontada') ? 0.0 : $comision;
    $cuotaComision = ($modalidad === 'solo_interes' || $comisionTipo === 'descontada') ? 0.0 : ($comision / max(1, count($tabla)));
    $sumPureInt = 0.0;
    for ($i = 0; $i < $cuotaActualIndex && $i < count($tabla); $i++) {
        $sumPureInt += max(0.0, floatval($tabla[$i]['interes']) - $cuotaComision);
    }

    $saldoBaseProrrateo = $cuotaActualIndex === 0
        ? $monto
        : (isset($tabla[$cuotaActualIndex - 1]) ? floatval($tabla[$cuotaActualIndex - 1]['saldo_restante']) : $saldoCapital);
    if ($abonosExtraCapital > 0) {
        $saldoBaseProrrateo = $saldoCapital;
    }

    $intProrrat = 0.0;
    if ($saldoCapital > 0.01 && $diasDesdeInicio >= $diasSinInteres && $tasaMensual > 0) {
        if ($modalidad === 'pago_unico') {
            $rDiaria = ($tasaMensual / 100.0) / PV_DIAS_COMERCIALES_MES;
            $intProrrat = $saldoCapital * $rDiaria * max(0, $diasDesdeInicio);
            $sumPureInt = 0.0;
        } else {
            $rMensual = $tasaMensual / 100.0;
            $intProrrat = $saldoBaseProrrateo * $rMensual * (max(0, $diasPeriodoActual) / PV_DIAS_COMERCIALES_MES);
        }
    }

    if ($todosConDesglose && !empty($pagosNormalizados)) {
        $interesLiquidacion = max(0.0, $interesCorrientePendiente + max(0.0, $comisionPorCobrar - $comisionPagada));
        $montoLiquidacion = max(0.0, $saldoCapital + $interesLiquidacion);
    } else {
        $totalDeudaAbsoluta = $monto + $comisionPorCobrar + $sumPureInt + $intProrrat;
        $montoLiquidacionReal = max(0.0, $totalDeudaAbsoluta - $totalPagado);
        $interesLiquidacion = max(0.0, $montoLiquidacionReal - $saldoCapital);
        $montoLiquidacion = max(0.0, $saldoCapital + $interesLiquidacion);
    }

    // Mora legal y periodo de gracia (no aplica en solo_interes sin fecha fija salvo que venza interés? En solo_interes también vence cuota mensual si se desea, pero mantenemos regla clara: aplica cuando hay proxima_cuota vencida y no está pagado/refinanciado/castigado)
    $estadoRaw = $prestamo['estado'] ?? 'activo';
    $cerrado = in_array($estadoRaw, ['pagado', 'refinanciado', 'castigado'], true);
    $enMora = false;
    $enGracia = false;
    $diasAtraso = 0;
    $diasGraciaRestantes = 0;
    $interesMora = 0.0;
    $tasaMoraMensual = pvResolverTasaMora($prestamo, $tasaUsuraEA);

    if (!$cerrado && $modalidad !== 'solo_interes' && $proximaCuota) {
        $fechaVenc = $proximaCuota['fecha_vencimiento'];
        if ($fechaEvaluacion > $fechaVenc) {
            $diasAtraso = pvDiffDays($fechaVenc, $fechaEvaluacion);
            if ($diasAtraso > $diasGraciaMax) {
                $enMora = true;
                if ($pendienteCuota > 0 && $tasaMoraMensual > 0) {
                    $interesMora = round($pendienteCuota * ($tasaMoraMensual / 100.0) * ($diasAtraso / PV_DIAS_COMERCIALES_MES), 2);
                }
            } else {
                $enGracia = true;
                $diasGraciaRestantes = max(0, $diasGraciaMax - $diasAtraso);
            }
        }
    }

    $agingBucket = 'al_dia';
    if ($cerrado) {
        $agingBucket = $estadoRaw;
    } elseif ($enMora) {
        if ($diasAtraso <= 30) $agingBucket = 'mora_1_30';
        elseif ($diasAtraso <= 60) $agingBucket = 'mora_31_60';
        elseif ($diasAtraso <= 90) $agingBucket = 'mora_61_90';
        else $agingBucket = 'mora_mas_90';
    } elseif ($enGracia) {
        $agingBucket = 'en_gracia';
    }

    if ($modalidad === 'solo_interes') {
        $totalProgramado = null;
    } else {
        $totalFuturoProgramado = array_sum(array_map(
            fn($c) => floatval($c['cuota_total']),
            array_slice($tabla, $cuotaActualIndex)
        ));
        $totalProgramado = round(
            $totalPagado + max(0.0, $totalFuturoProgramado - $abonoCuotaActual),
            2
        );
    }

    $cuotaConMora = round($pendienteCuota + $interesMora, 2);
    $montoLiquidacionConMora = round($montoLiquidacion + $interesMora, 2);

    // ROI real del holding (si fue compra_cartera, el costo invertido es valor_compra_cartera)
    $isCompraCartera = ($prestamo['tipo_origen'] ?? 'originacion_propia') === 'compra_cartera';
    $baseInversion = ($isCompraCartera && floatval($prestamo['valor_compra_cartera'] ?? 0) > 0)
        ? floatval($prestamo['valor_compra_cartera'])
        : $monto;

    // Si es un préstamo propio o legacy sin cesion_previa, lo cobrado por el holding coincide con total_pagado/interes_pagado
    if (!$hayCesionPrevia && !$todosConDesglose) {
        $totalPagadoHolding = $totalPagado;
        $capitalPagadoHolding = $capitalPagado;
        $interesPagadoHolding = $interesPagado + $moraPagada + $comisionPagada;
    }

    // Ganancia neta del holding hasta hoy (en compra_cartera: total_pagado_holding - valor_compra_cartera si supera inversión, o interés+diferencial)
    $roiHoldingPct = $baseInversion > 0
        ? round((($totalPagadoHolding - $capitalPagadoHolding + max(0.0, ($isCompraCartera ? ($capitalPagadoHolding - $baseInversion) : 0.0))) / $baseInversion) * 100.0, 2)
        : 0.0;

    return [
        'cuota' => round($cuota, 2),
        'tabla' => $tabla,
        'total_pagado' => round($totalPagado, 2),
        'total_pagado_holding' => round($totalPagadoHolding, 2),
        'capital_pagado' => round($capitalPagado, 2),
        'capital_pagado_holding' => round($capitalPagadoHolding, 2),
        'interes_pagado' => round($interesPagado + $moraPagada + $comisionPagada, 2),
        'interes_pagado_holding' => round($interesPagadoHolding, 2),
        'interes_corriente_pagado' => round($interesPagado, 2),
        'mora_pagada' => round($moraPagada, 2),
        'comision_pagada' => round($comisionPagada, 2),
        'saldo_capital' => round($saldoCapital, 2),
        'interes_liquidacion' => round($interesLiquidacion, 2),
        'monto_liquidacion' => round($montoLiquidacion, 2),
        'total_programado' => $totalProgramado,
        'abono_cuota_actual' => round($abonoCuotaActual, 2),
        'capital_pagado_periodo' => round($capitalPagadoPeriodo, 2),
        'interes_corriente_pendiente' => $interesCorrientePendiente,
        'dias_desde_inicio' => $diasDesdeInicio,
        'proxima_cuota' => $modalidad === 'solo_interes' ? null : $proximaCuota,
        'pendiente_cuota' => $modalidad === 'solo_interes' ? 0.0 : round($pendienteCuota, 2),
        'en_mora' => $enMora,
        'en_gracia' => $enGracia,
        'dias_atraso' => $diasAtraso,
        'dias_gracia_restantes' => $diasGraciaRestantes,
        'dias_gracia_max' => $diasGraciaMax,
        'tasa_mora_mensual' => round($tasaMoraMensual, 2),
        'tasa_usura_mensual' => round(pvEASimpleAMensual($tasaUsuraEA), 2),
        'excede_usura' => pvCalcularTasaEA($tasaMensual) > $tasaUsuraEA,
        'interes_mora' => $interesMora,
        'cuota_con_mora' => $cuotaConMora,
        'monto_liquidacion_con_mora' => $montoLiquidacionConMora,
        'aging_bucket' => $agingBucket,
        'base_inversion' => round($baseInversion, 2),
        'roi_holding_pct' => $roiHoldingPct,
    ];
}

function pvAnotarDesglosesLegacy(array $prestamo, array $pagos, string $fechaCorte): array {
    $legacyIndices = [];
    $legacyTotal = 0.0;
    $capitalDetallado = 0.0;

    foreach ($pagos as $index => $pago) {
        if (($pago['tipo_pago'] ?? 'cuota') === 'cesion_previa') {
            continue;
        }
        $desglose = floatval($pago['monto_capital'] ?? 0)
            + floatval($pago['monto_interes'] ?? 0)
            + floatval($pago['monto_mora'] ?? 0)
            + floatval($pago['monto_comision'] ?? 0);
        $monto = max(0.0, floatval($pago['monto'] ?? 0));
        if ($monto > 0 && $desglose <= 0.009) {
            $legacyIndices[] = $index;
            $legacyTotal += $monto;
        } else {
            $capitalDetallado += max(0.0, floatval($pago['monto_capital'] ?? 0));
        }
    }

    if (!$legacyIndices) {
        return $pagos;
    }

    $estado = pvCalcularEstadoPrestamo($prestamo, $pagos, $fechaCorte);
    $legacyCapitalTotal = min(
        $legacyTotal,
        max(0.0, floatval($estado['capital_pagado_holding']) - $capitalDetallado)
    );
    $capitalPendienteAsignar = round($legacyCapitalTotal, 2);
    $ultimoIndice = count($legacyIndices) - 1;

    foreach ($legacyIndices as $position => $index) {
        $monto = round(max(0.0, floatval($pagos[$index]['monto'] ?? 0)), 2);
        $capital = $position === $ultimoIndice
            ? $capitalPendienteAsignar
            : min($monto, round($legacyCapitalTotal * $monto / max(0.01, $legacyTotal), 2));
        $capital = min($monto, max(0.0, $capital));
        $interesEstimado = round($monto - $capital, 2);

        $pagos[$index]['monto_capital'] = round($capital, 2);
        $pagos[$index]['monto_interes'] = $interesEstimado;
        $pagos[$index]['monto_mora'] = 0.0;
        $pagos[$index]['monto_comision'] = 0.0;
        $pagos[$index]['desglose_estimado'] = true;

        $capitalPendienteAsignar = round($capitalPendienteAsignar - $capital, 2);
    }

    return $pagos;
}

function pvEnriquecerPrestamo(array $prestamo, array $pagos, string $fechaEvaluacion, float $tasaUsuraEA = PV_USURA_EA_DEFAULT): array {
    $estado = pvCalcularEstadoPrestamo($prestamo, $pagos, $fechaEvaluacion, $tasaUsuraEA);
    $monto = floatval($prestamo['monto_original']);
    $totalProg = $estado['total_programado'];

    return array_merge($prestamo, [
        'total_pagado' => $estado['total_pagado'],
        'total_pagado_holding' => $estado['total_pagado_holding'],
        'cuota' => $estado['cuota'],
        'capital_pagado' => $estado['capital_pagado'],
        'capital_pagado_holding' => $estado['capital_pagado_holding'],
        'interes_pagado' => $estado['interes_pagado'],
        'interes_pagado_holding' => $estado['interes_pagado_holding'],
        'interes_corriente_pagado' => $estado['interes_corriente_pagado'],
        'mora_pagada' => $estado['mora_pagada'],
        'comision_pagada' => $estado['comision_pagada'],
        'saldo_capital' => $estado['saldo_capital'],
        'interes_liquidacion' => $estado['interes_liquidacion'],
        'monto_liquidacion' => $estado['monto_liquidacion'],
        'total_programado' => $totalProg,
        'total_intereses_programados' => $totalProg !== null ? round($totalProg - $monto, 2) : null,
        'saldo_programado' => $totalProg !== null ? round(max(0.0, $totalProg - $estado['total_pagado']), 2) : $estado['saldo_capital'],
        'abono_cuota_actual' => $estado['abono_cuota_actual'],
        'dias_desde_inicio' => $estado['dias_desde_inicio'],
        'proxima_cuota' => $estado['proxima_cuota'],
        'pendiente_cuota' => $estado['pendiente_cuota'],
        'en_mora' => $estado['en_mora'],
        'en_gracia' => $estado['en_gracia'],
        'dias_atraso' => $estado['dias_atraso'],
        'dias_gracia_restantes' => $estado['dias_gracia_restantes'],
        'dias_gracia_max' => $estado['dias_gracia_max'],
        'tasa_mora_mensual' => $estado['tasa_mora_mensual'],
        'tasa_usura_mensual' => $estado['tasa_usura_mensual'],
        'excede_usura' => $estado['excede_usura'],
        'interes_mora' => $estado['interes_mora'],
        'cuota_con_mora' => $estado['cuota_con_mora'],
        'monto_liquidacion_con_mora' => $estado['monto_liquidacion_con_mora'],
        'aging_bucket' => $estado['aging_bucket'],
        'base_inversion' => $estado['base_inversion'],
        'roi_holding_pct' => $estado['roi_holding_pct'],
        'tasa_ea' => pvCalcularTasaEA(floatval($prestamo['tasa_mensual'] ?? 0)),
    ]);
}

/**
 * Calcula el desglose contable de un pago nuevo siguiendo prelación financiera:
 * 1) Mora -> 2) Comisión / Interés exigible -> 3) Capital
 */
function pvCalcularDesglosePago(
    array $prestamo,
    array $estadoActual,
    float $montoPago,
    string $tipoPago = 'cuota'
): array {
    $montoPago = max(0.0, round($montoPago, 2));
    $saldoCapital = floatval($estadoActual['saldo_capital']);

    if ($tipoPago === 'abono_capital') {
        $mora = min($montoPago, floatval($estadoActual['interes_mora']));
        $rem = round($montoPago - $mora, 2);
        $interes = min($rem, floatval($estadoActual['interes_corriente_pendiente'] ?? 0));
        $capital = min(round($rem - $interes, 2), $saldoCapital);
        return [
            'monto_capital' => round($capital, 2),
            'monto_abono_extra' => round($capital, 2),
            'monto_cuota_aplicado' => 0.0,
            'monto_interes' => round($interes, 2),
            'monto_mora' => round($mora, 2),
            'monto_comision' => 0.0,
        ];
    }

    if ($tipoPago === 'liquidacion' || $montoPago + 0.01 >= floatval($estadoActual['monto_liquidacion_con_mora'])) {
        $mora = min($montoPago, floatval($estadoActual['interes_mora']));
        $rem = round($montoPago - $mora, 2);
        $interesLiq = min($rem, floatval($estadoActual['interes_liquidacion']));
        $rem2 = round($rem - $interesLiq, 2);
        $capital = min($rem2, $saldoCapital);
        $extraInt = round(max(0.0, $rem2 - $capital), 2);
        return [
            'monto_capital' => round($capital, 2),
            'monto_abono_extra' => 0.0,
            'monto_cuota_aplicado' => 0.0,
            'monto_interes' => round($interesLiq + $extraInt, 2),
            'monto_mora' => round($mora, 2),
            'monto_comision' => 0.0,
        ];
    }

    // Pago ordinario de cuota
    $mora = min($montoPago, floatval($estadoActual['interes_mora']));
    $rem = round($montoPago - $mora, 2);

    $modalidad = $prestamo['modalidad'] ?? 'amortizacion';
    if ($modalidad === 'solo_interes') {
        $interesPendiente = floatval($estadoActual['interes_corriente_pendiente'] ?? $estadoActual['cuota']);
        $interes = min($rem, $interesPendiente);
        $capitalExtra = min(round($rem - $interes, 2), $saldoCapital);
        $capital = $capitalExtra;
        return [
            'monto_capital' => round($capital, 2),
            'monto_abono_extra' => round($capitalExtra, 2),
            'monto_cuota_aplicado' => round(min($rem, $interesPendiente), 2),
            'monto_interes' => round($interes, 2),
            'monto_mora' => round($mora, 2),
            'monto_comision' => 0.0,
        ];
    }

    $prox = $estadoActual['proxima_cuota'] ?? null;
    if (!$prox) {
        $capital = min($rem, $saldoCapital);
        $interes = round(max(0.0, $rem - $capital), 2);
        return [
            'monto_capital' => round($capital, 2),
            'monto_abono_extra' => round($capital, 2),
            'monto_cuota_aplicado' => 0.0,
            'monto_interes' => round($interes, 2),
            'monto_mora' => round($mora, 2),
            'monto_comision' => 0.0,
        ];
    }

    $yaAbonado = floatval($estadoActual['abono_cuota_actual']);
    $cuotaPendiente = max(0.0, floatval($estadoActual['pendiente_cuota'] ?? ($prox['cuota_total'] - $yaAbonado)));
    $montoCuota = min($rem, $cuotaPendiente);
    $interesPendiente = floatval($estadoActual['interes_corriente_pendiente'] ?? $prox['interes']);
    $interes = min($rem, $interesPendiente);
    $capital = min(round($rem - $interes, 2), $saldoCapital);
    $capitalPagadoCuota = max(0.0, floatval($estadoActual['capital_pagado_periodo'] ?? 0));
    $capitalProgramado = floatval($prox['capital']);
    $capitalDesdeCuota = max(0.0, $montoCuota - min($montoCuota, $interesPendiente));
    $capitalExtraCuota = max(0.0, $capitalDesdeCuota - max(0.0, $capitalProgramado - $capitalPagadoCuota));
    $capitalFueraCuota = max(0.0, $capital - $capitalDesdeCuota);
    $capitalExtra = min($capital, $capitalExtraCuota + $capitalFueraCuota);

    return [
        'monto_capital' => round($capital, 2),
        'monto_abono_extra' => round($capitalExtra, 2),
        'monto_cuota_aplicado' => round($montoCuota, 2),
        'monto_interes' => round($interes, 2),
        'monto_mora' => round($mora, 2),
        'monto_comision' => 0.0,
    ];
}

/**
 * Comparador financiero: Otorgar préstamo personalmente (100% intereses propios)
 * vs otorgarlo desde el Holding Boxwill (nómina + participación en utilidades + capitalización).
 */
function pvSimularDecisionPersonalVsHolding(array $params): array {
    $monto = max(0.0, floatval($params['monto'] ?? 0));
    $tasaMensual = max(0.0, floatval($params['tasa_mensual'] ?? 0));
    $numCuotas = max(1, intval($params['num_cuotas'] ?? 1));
    $comision = max(0.0, floatval($params['comision'] ?? 0));
    $modalidad = $params['modalidad'] ?? 'amortizacion';
    $periodicidad = $params['periodicidad'] ?? 'mensual';
    $tasaBancoEA = max(0.0, floatval($params['tasa_banco_ea'] ?? 8.0));
    $porcentajeNomina = max(0.0, min(100.0, floatval($params['porcentaje_nomina'] ?? 0.0)));
    $participacionSocietaria = max(0.0, min(100.0, floatval($params['participacion_utilidades'] ?? 50.0)));

    $tablaRes = pvConstruirTabla($monto, $tasaMensual, $numCuotas, date('Y-m-d'), $comision, $modalidad, $periodicidad, 'diferida');
    if ($modalidad === 'solo_interes') {
        $tasaPer = pvTasaPeriodo($tasaMensual, $periodicidad) / 100.0;
        $utilidadBruta = ($monto * $tasaPer * $numCuotas) + $comision;
    } else {
        $totalRecibir = array_sum(array_map(fn($c) => floatval($c['cuota_total']), $tablaRes['tabla']));
        $utilidadBruta = max(0.0, $totalRecibir - $monto);
    }

    $diasTotales = $numCuotas * pvDiasPorPeriodicidad($periodicidad);
    $mesesEquiv = max(1.0, $diasTotales / PV_DIAS_COMERCIALES_MES);

    // En Holding: primero se descuenta nómina sobre utilidad neta, y sobre el remanente aplica participación societaria
    $ingresoNomina = $utilidadBruta * ($porcentajeNomina / 100.0);
    $utilidadDespuesNomina = max(0.0, $utilidadBruta - $ingresoNomina);
    $tuParteUtilidad = $utilidadDespuesNomina * ($participacionSocietaria / 100.0);
    $tuIngresoTotalHolding = $ingresoNomina + $tuParteUtilidad;
    $retenidoSociosOHolding = max(0.0, $utilidadBruta - $tuIngresoTotalHolding);

    // Costo de oportunidad en banco de Boxwill durante el mismo plazo
    $rendimientoBancoEquiv = $monto * (pow(1 + ($tasaBancoEA / 100.0), $diasTotales / 365.0) - 1);
    $spreadVsBanco = $utilidadBruta - $rendimientoBancoEquiv;
    $tasaPrestamoEA = pvCalcularTasaEA($tasaMensual);

    return [
        'monto' => round($monto, 2),
        'meses_equivalentes' => round($mesesEquiv, 2),
        'tasa_ea' => $tasaPrestamoEA,
        'cuota_estimada' => round($tablaRes['cuota'], 2),
        'utilidad_total_prestamo' => round($utilidadBruta, 2),
        'escenario_personal' => [
            'ganancia_tuya' => round($utilidadBruta, 2),
            'promedio_mensual' => round($utilidadBruta / $mesesEquiv, 2),
            'porcentaje_efectivo' => 100.0,
        ],
        'escenario_holding' => [
            'ganancia_holding' => round($utilidadBruta, 2),
            'tu_nomina' => round($ingresoNomina, 2),
            'tu_participacion_utilidad' => round($tuParteUtilidad, 2),
            'ganancia_tuya_total' => round($tuIngresoTotalHolding, 2),
            'promedio_mensual_tuyo' => round($tuIngresoTotalHolding / $mesesEquiv, 2),
            'capital_para_socios_y_crecimiento' => round($retenidoSociosOHolding, 2),
            'porcentaje_efectivo_tuyo' => $utilidadBruta > 0 ? round(($tuIngresoTotalHolding / $utilidadBruta) * 100.0, 2) : 0.0,
        ],
        'costo_oportunidad' => [
            'tasa_banco_ea' => $tasaBancoEA,
            'rendimiento_si_queda_en_banco' => round($rendimientoBancoEquiv, 2),
            'ganancia_extra_vs_banco' => round($spreadVsBanco, 2),
            'supera_banco' => $tasaPrestamoEA > $tasaBancoEA,
        ],
        'diferencia_personal_vs_holding' => round($utilidadBruta - $tuIngresoTotalHolding, 2),
    ];
}
