<?php
require_once 'config.php';
require_once __DIR__ . '/lib/accounts.php';
require_once __DIR__ . '/lib/currency.php';
require_once __DIR__ . '/lib/us_stocks.php';

session_start();
if (!isset($_SESSION['authenticated']) || $_SESSION['authenticated'] !== true) {
    http_response_code(401);
    echo json_encode(['error' => 'No autenticado']);
    exit();
}
// Permite que las consultas paralelas de esta sesión se ejecuten a la vez.
session_write_close();

$userId = (int)$_SESSION['user_id'];
ensureBankAccountSchema($pdo, $userId);
ensureCurrencyTables($pdo);
ensureUSStockTables($pdo);

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    $market = $_GET['mercado'] ?? 'usa';
    // La tarjeta de patrimonio solo necesita una valoración rápida. Reutiliza
    // la última cotización disponible y deja las consultas en vivo a la pestaña.
    $cacheOnly = !empty($_GET['cache_only']);
    $markets = $market === 'todos' ? ['usa', 'colombia', 'europa'] : [$market];
    $portfolios = [];
    foreach ($markets as $portfolioMarket) {
        $portfolios[$portfolioMarket] = getPortfolio($pdo, $userId, $portfolioMarket, !empty($_GET['refresh']), $cacheOnly);
    }
    echo json_encode($market === 'todos' ? $portfolios : $portfolios[$market]);
} elseif ($method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true) ?? [];
    if (($data['action'] ?? '') === 'dividendo') {
        addDividend($pdo, $userId, $data);
    } elseif (($data['action'] ?? '') === 'migrar_legado') {
        migrateLegacyInvestment($pdo, $userId, $data);
    } elseif (($data['action'] ?? '') === 'operacion') {
        addTrade($pdo, $userId, $data);
    } else {
        http_response_code(400);
        echo json_encode(['error' => 'Acción no válida.']);
    }
} elseif ($method === 'PUT') {
    $data = json_decode(file_get_contents('php://input'), true) ?? [];
    if (($data['action'] ?? '') === 'editar_operacion') {
        updateTrade($pdo, $userId, $data);
    } else {
        http_response_code(400);
        echo json_encode(['error' => 'Acción no válida.']);
    }
} else {
    http_response_code(405);
    echo json_encode(['error' => 'Método no permitido']);
}

function getPortfolio($pdo, $userId, $market, $forceRefresh = false, $cacheOnly = false) {
    if (!in_array($market, ['usa', 'colombia', 'europa'], true)) {
        http_response_code(400);
        return ['error' => 'Mercado no válido.'];
    }

    $stmt = $pdo->prepare("SELECT t.*, a.nombre AS cuenta_nombre
        FROM acciones_usa_operaciones t
        JOIN cuenta_cuentas a ON a.id = t.account_id AND a.user_id = t.user_id
        WHERE t.user_id = ? AND t.mercado = ? ORDER BY t.fecha DESC, t.id DESC");
    $stmt->execute([$userId, $market]);
    $trades = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare("SELECT d.*, d.bruto_usd AS bruto, d.retencion_usd AS retencion,
        d.neto_usd AS neto, a.nombre AS cuenta_nombre FROM acciones_usa_dividendos d
        JOIN cuenta_cuentas a ON a.id = d.account_id AND a.user_id = d.user_id
        WHERE d.user_id = ? AND d.mercado = ? ORDER BY d.fecha DESC, d.id DESC LIMIT 100");
    $stmt->execute([$userId, $market]);
    $dividends = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare("SELECT moneda, COALESCE(SUM(bruto_usd), 0) AS bruto,
        COALESCE(SUM(retencion_usd), 0) AS retencion,
        COALESCE(SUM(neto_usd), 0) AS neto,
        COALESCE(SUM(bruto_usd * tasa_usd_cop), 0) AS bruto_cop,
        COALESCE(SUM(retencion_usd * tasa_usd_cop), 0) AS retencion_cop,
        COALESCE(SUM(monto_cop), 0) AS neto_cop
        FROM acciones_usa_dividendos WHERE user_id = ? AND mercado = ? GROUP BY moneda");
    $stmt->execute([$userId, $market]);
    $dividendTotals = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $holdings = [];
    $allRatesAvailable = true;
    $fxError = null;
    foreach (array_reverse($trades) as $trade) {
        $symbol = $trade['simbolo'];
        $key = $market . ':' . $symbol . ':' . $trade['account_id'] . ':' . $trade['moneda'];
        if (!isset($holdings[$key])) {
            $holdings[$key] = [
                'simbolo' => $symbol, 'empresa' => $trade['empresa'],
                'mercado' => $market, 'moneda' => $trade['moneda'],
                'account_id' => (int)$trade['account_id'], 'cuenta_nombre' => $trade['cuenta_nombre'],
                'cantidad' => 0.0, 'costo_base' => 0.0, 'costo_base_cop' => 0.0,
                'ganancia_realizada' => 0.0, 'ganancia_realizada_cop' => 0.0
            ];
        }
        $quantity = (float)$trade['cantidad'];
        $price = (float)$trade['precio'];
        $fees = (float)$trade['comision'];
        $localAmount = $quantity * $price + ($trade['tipo'] === 'compra' ? $fees : -$fees);
        $amountCop = is_numeric($trade['monto_cop']) ? (float)$trade['monto_cop'] : null;
        if ($amountCop === null) {
            try {
                $amountCop = $localAmount * getExchangeRate($pdo, $trade['moneda'], 'COP');
            } catch (Exception $e) {
                $allRatesAvailable = false;
                $fxError = $e->getMessage();
            }
        }
        if ($trade['tipo'] === 'compra') {
            $holdings[$key]['cantidad'] += $quantity;
            $holdings[$key]['costo_base'] += $localAmount;
            if ($amountCop === null || $holdings[$key]['costo_base_cop'] === null) {
                $holdings[$key]['costo_base_cop'] = null;
            } else {
                $holdings[$key]['costo_base_cop'] += $amountCop;
            }
        } else {
            $held = $holdings[$key]['cantidad'];
            $costPerShare = $held > 0 ? $holdings[$key]['costo_base'] / $held : 0;
            $soldCost = $costPerShare * $quantity;
            $soldCostCop = $held > 0 && $holdings[$key]['costo_base_cop'] !== null
                ? ($holdings[$key]['costo_base_cop'] / $held) * $quantity
                : null;
            $holdings[$key]['costo_base'] -= $soldCost;
            if ($soldCostCop === null || $amountCop === null) {
                $holdings[$key]['costo_base_cop'] = null;
                $holdings[$key]['ganancia_realizada_cop'] = null;
                $allRatesAvailable = false;
            } else {
                $holdings[$key]['costo_base_cop'] -= $soldCostCop;
                if ($holdings[$key]['ganancia_realizada_cop'] !== null) {
                    $holdings[$key]['ganancia_realizada_cop'] += $amountCop - $soldCostCop;
                }
            }
            $holdings[$key]['cantidad'] -= $quantity;
            $holdings[$key]['ganancia_realizada'] += $quantity * $price - $fees - $soldCost;
        }
    }

    $positions = [];
    $quoteErrors = [];
    $valueByCurrency = [];
    $totalValueCop = 0.0;
    $totalCostCop = 0.0;
    $totalRealizedCop = 0.0;
    $allQuotesAvailable = true;
    foreach ($holdings as $holding) {
        if ($holding['ganancia_realizada_cop'] === null) $allRatesAvailable = false;
        else $totalRealizedCop += $holding['ganancia_realizada_cop'];
    }
    foreach ($holdings as $holding) {
        $symbol = $holding['simbolo'];
        if ($holding['cantidad'] <= 0.00000001) continue;
        $currency = $holding['moneda'];
        [$price, $quotedAt, $error] = getMarketQuote($pdo, $symbol, $currency, $forceRefresh, $cacheOnly);
        if ($error) $quoteErrors[$symbol] = $error;
        $marketValue = $price === null ? null : $holding['cantidad'] * $price;
        $unrealized = $marketValue === null ? null : $marketValue - $holding['costo_base'];
        if ($marketValue !== null) {
            $valueByCurrency[$currency] = ($valueByCurrency[$currency] ?? 0) + $marketValue;
        }
        else $allQuotesAvailable = false;
        $rate = null;
        $valueCop = null;
        $costCop = $holding['costo_base_cop'];
        $realizedCop = $holding['ganancia_realizada_cop'];
        try {
            $rate = getExchangeRate($pdo, $currency, 'COP');
            $valueCop = $marketValue === null ? null : round($marketValue * $rate, 2);
            if ($valueCop !== null) $totalValueCop += $valueCop;
            if ($costCop !== null) $totalCostCop += $costCop;
        } catch (Exception $e) {
            $allRatesAvailable = false;
            $fxError = $e->getMessage();
        }
        $positions[] = [
            'simbolo' => $symbol, 'empresa' => $holding['empresa'],
            'mercado' => $market, 'moneda' => $currency,
            'account_id' => $holding['account_id'], 'cuenta_nombre' => $holding['cuenta_nombre'],
            'cantidad' => round($holding['cantidad'], 8),
            'costo_base' => round($holding['costo_base'], 2),
            'precio_actual' => $price, 'valor_mercado' => $marketValue === null ? null : round($marketValue, 2),
            'ganancia_no_realizada' => $unrealized === null ? null : round($unrealized, 2),
            'ganancia_realizada' => round($holding['ganancia_realizada'], 2),
            'valor_mercado_cop' => $valueCop, 'costo_base_cop' => $costCop,
            'ganancia_no_realizada_cop' => $valueCop === null || $costCop === null ? null : round($valueCop - $costCop, 2),
            'ganancia_realizada_cop' => $realizedCop,
            'cotizado_en' => $quotedAt
        ];
    }

    return [
        'mercado' => $market, 'moneda' => $market === 'usa' ? 'USD' : ($market === 'colombia' ? 'COP' : null),
        'valor_mercado' => !$positions ? 0 : (count($valueByCurrency) === 1 && $allQuotesAvailable ? round(array_sum($valueByCurrency), 2) : null),
        'totales_por_moneda' => array_map(fn($currency, $value) => ['moneda' => $currency, 'valor_mercado' => round($value, 2)], array_keys($valueByCurrency), array_values($valueByCurrency)),
        'costo_base' => $allRatesAvailable ? round($totalCostCop, 2) : null,
        'ganancia_realizada' => $allRatesAvailable ? round($totalRealizedCop, 2) : null,
        'ganancia_no_realizada' => $allQuotesAvailable && $allRatesAvailable ? round($totalValueCop - $totalCostCop, 2) : null,
        'valor_mercado_cop' => !$positions ? 0 : (!$allQuotesAvailable || !$allRatesAvailable ? null : round($totalValueCop, 2)),
        'posiciones' => $positions, 'operaciones' => $trades,
        'dividendos' => $dividends, 'totales_dividendos' => $dividendTotals,
        'errores_cotizacion' => $quoteErrors, 'error_tipo_cambio' => $fxError,
        'fuente_cotizacion' => 'Yahoo Finance (cotización de mercado, puede tener retraso; valores convertidos a COP con tasa actual)'
    ];
}

function getMarketQuote($pdo, $symbol, $currency, $forceRefresh = false, $cacheOnly = false) {
    $cached = null;
    $stmt = $pdo->prepare("SELECT precio, moneda, actualizado_en FROM acciones_usa_cotizaciones WHERE simbolo = ?");
    $stmt->execute([$symbol]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($row && $row['moneda'] === $currency) $cached = $row;
    if ($cacheOnly && $cached) {
        return [(float)$cached['precio'], $cached['actualizado_en'], null];
    }
    if ($cacheOnly) {
        return [null, null, "No hay una cotización guardada para {$symbol}."];
    }
    if (!$forceRefresh && $cached && strtotime($cached['actualizado_en']) > time() - 300) {
        return [(float)$cached['precio'], $cached['actualizado_en'], null];
    }

    $url = 'https://query1.finance.yahoo.com/v8/finance/chart/' . rawurlencode($symbol) . '?interval=1d&range=1d';
    $context = stream_context_create(['http' => [
        'timeout' => 8, 'ignore_errors' => true,
        'header' => "User-Agent: Mozilla/5.0\r\nAccept: application/json\r\n"
    ]]);
    $response = @file_get_contents($url, false, $context);
    $data = $response === false ? null : json_decode($response, true);
    $meta = $data['chart']['result'][0]['meta'] ?? [];
    $price = $meta['regularMarketPrice'] ?? null;
    $quoteCurrencyRaw = (string)($meta['currency'] ?? $currency);
    $quoteCurrency = strtoupper($quoteCurrencyRaw);
    if ($quoteCurrencyRaw === 'GBp' || $quoteCurrency === 'GBX') {
        $quoteCurrency = 'GBP';
        if (is_numeric($price)) $price = (float)$price / 100;
    }
    if (is_numeric($price) && (float)$price > 0 && $quoteCurrency !== $currency) {
        return [null, null, "La cotización de {$symbol} está en {$quoteCurrency}, pero la cuenta/mercado está configurada en {$currency}."];
    }
    if (is_numeric($price) && (float)$price > 0) {
        $stmt = $pdo->prepare("INSERT INTO acciones_usa_cotizaciones (simbolo, moneda, precio) VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE moneda = VALUES(moneda), precio = VALUES(precio), actualizado_en = CURRENT_TIMESTAMP");
        $stmt->execute([$symbol, $currency, $price]);
        return [(float)$price, date(DATE_ATOM), null];
    }
    if ($cached) {
        return [(float)$cached['precio'], $cached['actualizado_en'], 'No se pudo actualizar la cotización; se muestra la última guardada.'];
    }
    return [null, null, 'No se pudo obtener una cotización para ' . $symbol . '.'];
}

function migrateLegacyInvestment($pdo, $userId, $data) {
    $legacyIdInput = $data['legacy_id'] ?? null;
    $accountInput = $data['account_id'] ?? null;
    $symbolInput = $data['simbolo'] ?? '';
    $nameInput = $data['empresa'] ?? '';
    $marketInput = $data['mercado'] ?? '';
    $currencyInput = $data['moneda'] ?? '';
    $legacyId = is_numeric($legacyIdInput) ? (int)$legacyIdInput : 0;
    $accountId = is_numeric($accountInput) ? (int)$accountInput : 0;
    $symbol = is_string($symbolInput) ? strtoupper(trim($symbolInput)) : '';
    $name = is_string($nameInput) ? trim($nameInput) : '';
    $market = is_string($marketInput) ? strtolower(trim($marketInput)) : '';
    $currency = is_string($currencyInput) ? strtoupper(trim($currencyInput)) : '';

    if ($legacyId <= 0 || $accountId <= 0 || !preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) ||
        $name === '' || strlen($name) > 120 || !isMarketCurrency($market, $currency)) {
        http_response_code(400);
        echo json_encode(['error' => 'Completa el ticker, empresa, mercado, moneda y cuenta con valores válidos.']);
        return;
    }

    $account = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $account->execute([$accountId, $userId]);
    if ($account->fetchColumn() !== $currency) {
        http_response_code(400);
        echo json_encode(['error' => "Selecciona una cuenta en {$currency}."]);
        return;
    }

    try {
        $rateCop = getExchangeRate($pdo, $currency, 'COP');
        $pdo->beginTransaction();

        $legacyQuery = $pdo->prepare("SELECT * FROM inversiones
            WHERE id = ? AND user_id = ? AND categoria = 'Acciones en Bolsa' FOR UPDATE");
        $legacyQuery->execute([$legacyId, $userId]);
        $legacy = $legacyQuery->fetch(PDO::FETCH_ASSOC);
        if (!$legacy) throw new InvalidArgumentException('No se encontró esa inversión antigua.');

        $existing = $pdo->prepare("SELECT id FROM acciones_usa_migraciones_legacy WHERE user_id = ? AND inversion_id = ?");
        $existing->execute([$userId, $legacyId]);
        if ($existing->fetchColumn()) throw new InvalidArgumentException('Esta inversión ya fue migrada.');

        $quantityInput = $data['cantidad'] ?? $legacy['cantidad'];
        $quantity = is_numeric($quantityInput) ? (float)$quantityInput : 0;
        $purchaseDate = (string)($legacy['fecha'] ?? '');
        if ($quantity <= 0 || !isValidTradeDate($purchaseDate)) {
            throw new InvalidArgumentException('La inversión necesita una cantidad mayor a cero y una fecha de compra válida.');
        }

        $expenses = $pdo->prepare("SELECT COALESCE(SUM(monto), 0) FROM inversion_gastos WHERE inversion_id = ? AND user_id = ?");
        $expenses->execute([$legacyId, $userId]);
        $costCop = (float)$legacy['monto'] + (float)$legacy['costo_operativo'] + (float)$expenses->fetchColumn();
        if ($costCop <= 0) throw new InvalidArgumentException('El costo de compra total debe ser mayor a cero.');

        $purchaseAmount = $costCop / $rateCop;
        $purchasePrice = round($purchaseAmount / $quantity, 8);
        if ($purchasePrice <= 0) throw new InvalidArgumentException('No se pudo calcular un precio de compra válido.');

        $isSold = $legacy['estado'] === 'vendido';
        $salePrice = null;
        $saleFee = null;
        $saleDate = null;
        $saleAmountCop = null;
        if ($isSold) {
            $saleGrossInput = $data['precio_venta'] ?? $legacy['precio_venta'];
            $saleFeeInput = $data['costo_operativo_venta'] ?? $legacy['costo_operativo_venta'];
            $saleDateInput = $data['fecha_venta'] ?? $legacy['fecha_venta'];
            $saleGrossCop = is_numeric($saleGrossInput) ? (float)$saleGrossInput : 0;
            $saleFeeCop = is_numeric($saleFeeInput) ? (float)$saleFeeInput : -1;
            $saleDate = is_string($saleDateInput) ? $saleDateInput : '';
            if ($saleGrossCop <= 0 || $saleFeeCop < 0 || $saleFeeCop >= $saleGrossCop ||
                !isValidTradeDate($saleDate) || $saleDate < $purchaseDate) {
                throw new InvalidArgumentException('La inversión liquidada necesita precio, costos de venta y fecha válidos; la fecha de venta no puede ser anterior a la compra.');
            }
            $salePrice = round(($saleGrossCop / $rateCop) / $quantity, 8);
            $saleFee = round(($saleFeeCop / $rateCop), 8);
            $saleAmountCop = round($saleGrossCop - $saleFeeCop, 2);
        }

        $dividendsQuery = $pdo->prepare("SELECT id, monto, fecha, notas FROM dividendos
            WHERE inversion_id = ? AND user_id = ? ORDER BY fecha, id FOR UPDATE");
        $dividendsQuery->execute([$legacyId, $userId]);
        $legacyDividends = $dividendsQuery->fetchAll(PDO::FETCH_ASSOC);

        $pdo->prepare("INSERT INTO acciones_usa_migraciones_legacy
            (user_id, inversion_id, account_id, mercado, moneda, simbolo) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$userId, $legacyId, $accountId, $market, $currency, $symbol]);

        $tradeInsert = $pdo->prepare("INSERT INTO acciones_usa_operaciones
            (user_id, account_id, mercado, moneda, simbolo, empresa, tipo, cantidad, precio, comision, monto_cop, tasa_cop, fecha)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $tradeInsert->execute([
            $userId, $accountId, $market, $currency, $symbol, $name,
            'compra', $quantity, $purchasePrice, 0, round($costCop, 2), $rateCop, $purchaseDate
        ]);
        if ($isSold) {
            $tradeInsert->execute([
                $userId, $accountId, $market, $currency, $symbol, $name,
                'venta', $quantity, $salePrice, $saleFee, $saleAmountCop, $rateCop, $saleDate
            ]);
        }

        $dividendInsert = $pdo->prepare("INSERT INTO acciones_usa_dividendos
            (user_id, account_id, mercado, moneda, simbolo, bruto_usd, retencion_usd, neto_usd, monto_cop, tasa_usd_cop, fecha, notas)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)");
        foreach ($legacyDividends as $dividend) {
            $amountCop = (float)$dividend['monto'];
            if ($amountCop <= 0) continue;
            $amount = round($amountCop / $rateCop, 2);
            $dividendDate = $dividend['fecha'] ?: $purchaseDate;
            $notes = trim('Migrado desde Portafolio General; registro #' . $dividend['id'] . ' ' . (string)($dividend['notas'] ?? ''));
            $dividendInsert->execute([
                $userId, $accountId, $market, $currency, $symbol, $amount, $amount,
                round($amountCop, 2), $rateCop, $dividendDate, $notes
            ]);
        }

        $pdo->commit();
        http_response_code(201);
        echo json_encode([
            'success' => true,
            'operaciones_migradas' => $isSold ? 2 : 1,
            'dividendos_migrados' => count(array_filter($legacyDividends, fn($item) => (float)$item['monto'] > 0)),
            'tipo_cambio_cop' => $rateCop
        ]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ($e instanceof InvalidArgumentException) {
            http_response_code(400);
            echo json_encode(['error' => $e->getMessage()]);
            return;
        }
        error_log('Error al migrar una acción heredada: ' . $e->getMessage());
        http_response_code(500);
        echo json_encode(['error' => 'No se pudo completar la migración de la inversión.']);
    }
}

function addTrade($pdo, $userId, $data) {
    $symbolInput = $data['simbolo'] ?? '';
    $nameInput = $data['empresa'] ?? '';
    $symbol = is_string($symbolInput) ? strtoupper(trim($symbolInput)) : '';
    $name = is_string($nameInput) ? trim($nameInput) : '';
    $type = $data['tipo'] ?? '';
    $quantityInput = $data['cantidad'] ?? null;
    $priceInput = $data['precio'] ?? null;
    $feesInput = $data['comision'] ?? 0;
    $accountInput = $data['account_id'] ?? null;
    $quantity = is_numeric($quantityInput) ? (float)$quantityInput : 0;
    $price = is_numeric($priceInput) ? (float)$priceInput : 0;
    $fees = is_numeric($feesInput) ? (float)$feesInput : -1;
    $accountId = is_numeric($accountInput) ? (int)$accountInput : 0;
    $marketInput = $data['mercado'] ?? '';
    $market = is_string($marketInput) ? strtolower(trim($marketInput)) : '';
    $currencyInput = $data['moneda'] ?? '';
    $currency = is_string($currencyInput) ? strtoupper(trim($currencyInput)) : '';
    $dateInput = $data['fecha'] ?? date('Y-m-d');
    $date = is_string($dateInput) ? $dateInput : '';

    if (!preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) || $name === '' || strlen($name) > 120 ||
        !in_array($type, ['compra', 'venta'], true) || $quantity <= 0 || $price <= 0 || $fees < 0 ||
        $accountId <= 0 || !isValidTradeDate($date) || !isMarketCurrency($market, $currency)) {
        http_response_code(400);
        echo json_encode(['error' => 'Completa mercado, ticker Yahoo, empresa, moneda, cuenta y valores válidos.']);
        return;
    }

    $stmt = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$accountId, $userId]);
    $accountCurrency = $stmt->fetchColumn();
    if ($accountCurrency !== $currency) {
        http_response_code(400);
        echo json_encode(['error' => "Selecciona una cuenta en {$currency} para operar este ticker."]);
        return;
    }

    try {
        $rateCop = getExchangeRate($pdo, $currency, 'COP');
        $pdo->beginTransaction();
        $amount = round($quantity * $price + ($type === 'compra' ? $fees : -$fees), 2);
        if ($amount <= 0) throw new InvalidArgumentException('La comisión no puede ser mayor que el valor de venta.');

        if ($type === 'compra') {
            $stmt = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo IN ('deposito','rendimiento','interes_prestamo') THEN monto
                WHEN tipo IN ('retiro','gasto','nomina') THEN -monto ELSE 0 END), 0)
                FROM cuenta_movimientos WHERE user_id = ? AND account_id = ?");
            $stmt->execute([$userId, $accountId]);
            if ((float)$stmt->fetchColumn() < $amount) throw new InvalidArgumentException("Saldo {$currency} insuficiente en la cuenta seleccionada.");
        } else {
            $stmt = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo = 'compra' THEN cantidad ELSE -cantidad END), 0)
                FROM acciones_usa_operaciones WHERE user_id = ? AND mercado = ? AND simbolo = ? AND moneda = ? AND account_id = ?");
            $stmt->execute([$userId, $market, $symbol, $currency, $accountId]);
            if ((float)$stmt->fetchColumn() + 0.00000001 < $quantity) throw new InvalidArgumentException('No tienes suficientes fracciones de esa acción para vender.');
        }

        $movementType = $type === 'compra' ? 'retiro' : 'deposito';
        $note = ucfirst($type) . " de {$quantity} {$symbol} a {$currency} {$price}; comisión {$currency} {$fees}; tasa {$currency}/COP {$rateCop}";
        $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, account_id, tipo, monto, monto_cop, fecha, inversion_ref, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $movementType, $amount, round($amount * $rateCop, 2), $date, $symbol, $note]);
        $movementId = (int)$pdo->lastInsertId();
        $stmt = $pdo->prepare("INSERT INTO acciones_usa_operaciones
            (user_id, account_id, mercado, moneda, simbolo, empresa, tipo, cantidad, precio, comision, monto_cop, tasa_cop, movimiento_id, fecha)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $market, $currency, $symbol, $name, $type, $quantity, $price, $fees, round($amount * $rateCop, 2), $rateCop, $movementId, $date]);
        $pdo->commit();
        http_response_code(201);
        echo json_encode(['success' => true, 'moneda_cop_aplicada' => $rateCop]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code($e instanceof InvalidArgumentException ? 400 : 502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}

function updateTrade($pdo, $userId, $data) {
    $idInput = $data['id'] ?? null;
    $symbolInput = $data['simbolo'] ?? '';
    $nameInput = $data['empresa'] ?? '';
    $type = $data['tipo'] ?? '';
    $quantityInput = $data['cantidad'] ?? null;
    $priceInput = $data['precio'] ?? null;
    $feesInput = $data['comision'] ?? 0;
    $accountInput = $data['account_id'] ?? null;
    $marketInput = $data['mercado'] ?? '';
    $currencyInput = $data['moneda'] ?? '';
    $dateInput = $data['fecha'] ?? '';
    $id = is_numeric($idInput) ? (int)$idInput : 0;
    $symbol = is_string($symbolInput) ? strtoupper(trim($symbolInput)) : '';
    $name = is_string($nameInput) ? trim($nameInput) : '';
    $quantity = is_numeric($quantityInput) ? (float)$quantityInput : 0;
    $price = is_numeric($priceInput) ? (float)$priceInput : 0;
    $fees = is_numeric($feesInput) ? (float)$feesInput : -1;
    $accountId = is_numeric($accountInput) ? (int)$accountInput : 0;
    $market = is_string($marketInput) ? strtolower(trim($marketInput)) : '';
    $currency = is_string($currencyInput) ? strtoupper(trim($currencyInput)) : '';
    $date = is_string($dateInput) ? $dateInput : '';

    if ($id <= 0 || !preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) || $name === '' || strlen($name) > 120 ||
        !in_array($type, ['compra', 'venta'], true) || $quantity <= 0 || $price <= 0 || $fees < 0 ||
        $accountId <= 0 || !isValidTradeDate($date) || !isMarketCurrency($market, $currency)) {
        http_response_code(400);
        echo json_encode(['error' => 'Completa ticker, empresa, tipo, cuenta y valores válidos.']);
        return;
    }

    $account = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $account->execute([$accountId, $userId]);
    if ($account->fetchColumn() !== $currency) {
        http_response_code(400);
        echo json_encode(['error' => "Selecciona una cuenta en {$currency} para operar este ticker."]);
        return;
    }

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT * FROM acciones_usa_operaciones WHERE id = ? AND user_id = ? FOR UPDATE");
        $stmt->execute([$id, $userId]);
        $old = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$old) throw new InvalidArgumentException('No se encontró la operación.');

        $oldPositionQuery = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo = 'compra' THEN cantidad ELSE -cantidad END), 0)
            FROM acciones_usa_operaciones
            WHERE user_id = ? AND mercado = ? AND simbolo = ? AND moneda = ? AND account_id = ? AND id <> ?");
        $oldPositionQuery->execute([
            $userId, $old['mercado'], $old['simbolo'], $old['moneda'], $old['account_id'], $id,
        ]);
        if ((float)$oldPositionQuery->fetchColumn() < -0.00000001) {
            throw new InvalidArgumentException('Esta edición dejaría ventas sin acciones disponibles en la posición original.');
        }

        $availableQuery = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo = 'compra' THEN cantidad ELSE -cantidad END), 0)
            FROM acciones_usa_operaciones
            WHERE user_id = ? AND mercado = ? AND simbolo = ? AND moneda = ? AND account_id = ? AND id <> ?");
        $availableQuery->execute([$userId, $market, $symbol, $currency, $accountId, $id]);
        $available = (float)$availableQuery->fetchColumn();
        if ($type === 'venta' && $available + 0.00000001 < $quantity) {
            throw new InvalidArgumentException('No tienes suficientes fracciones de esa acción para guardar esta venta.');
        }

        $movementId = (int)($old['movimiento_id'] ?? 0);
        $oldMovement = null;
        if ($movementId > 0) {
            $movementQuery = $pdo->prepare("SELECT * FROM cuenta_movimientos WHERE id = ? AND user_id = ? FOR UPDATE");
            $movementQuery->execute([$movementId, $userId]);
            $oldMovement = $movementQuery->fetch(PDO::FETCH_ASSOC);
            if (!$oldMovement) throw new RuntimeException('No se encontró el movimiento bancario asociado a esta operación.');
        } else {
            $oldAmount = round((float)$old['cantidad'] * (float)$old['precio'] +
                ($old['tipo'] === 'compra' ? (float)$old['comision'] : -(float)$old['comision']), 2);
            $oldMovementType = $old['tipo'] === 'compra' ? 'retiro' : 'deposito';
            $candidateQuery = $pdo->prepare("SELECT * FROM cuenta_movimientos
                WHERE user_id = ? AND account_id = ? AND tipo = ? AND fecha = ? AND inversion_ref = ?
                    AND ABS(monto - ?) < 0.011
                    AND notas LIKE ?
                ORDER BY id FOR UPDATE");
            $candidateQuery->execute([
                $userId, $old['account_id'], $oldMovementType, $old['fecha'], $old['simbolo'], $oldAmount,
                ucfirst($old['tipo']) . ' de % ' . $old['simbolo'] . ' a ' . $old['moneda'] . ' %',
            ]);
            $candidates = $candidateQuery->fetchAll(PDO::FETCH_ASSOC);
            if (count($candidates) > 1) {
                throw new InvalidArgumentException('Hay varios movimientos bancarios posibles para esta operación; no se puede editar de forma segura.');
            }
            if ($candidates) {
                $oldMovement = $candidates[0];
                $movementId = (int)$oldMovement['id'];
            }
        }

        $amount = round($quantity * $price + ($type === 'compra' ? $fees : -$fees), 2);
        if ($amount <= 0) throw new InvalidArgumentException('La comisión no puede ser mayor que el valor de venta.');
        $rateCop = $currency === $old['moneda'] && is_numeric($old['tasa_cop'])
            ? (float)$old['tasa_cop']
            : getExchangeRate($pdo, $currency, 'COP');
        $amountCop = round($amount * $rateCop, 2);

        if ($oldMovement && $type === 'compra') {
            $balanceQuery = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo IN ('deposito','rendimiento','interes_prestamo') THEN monto
                WHEN tipo IN ('retiro','gasto','nomina') THEN -monto ELSE 0 END), 0)
                FROM cuenta_movimientos WHERE user_id = ? AND account_id = ?");
            $balanceQuery->execute([$userId, $accountId]);
            $balance = (float)$balanceQuery->fetchColumn();
            if ((int)$oldMovement['account_id'] === $accountId) {
                $balance -= in_array($oldMovement['tipo'], ['deposito', 'rendimiento', 'interes_prestamo'], true)
                    ? (float)$oldMovement['monto']
                    : -(float)$oldMovement['monto'];
            }
            if ($balance + 0.00000001 < $amount) {
                throw new InvalidArgumentException("Saldo insuficiente en la cuenta seleccionada para esta compra.");
            }
        }

        $movementType = $type === 'compra' ? 'retiro' : 'deposito';
        $note = ucfirst($type) . " de {$quantity} {$symbol} a {$currency} {$price}; comisión {$currency} {$fees}; tasa {$currency}/COP {$rateCop}";
        if ($oldMovement) {
            $movementUpdate = $pdo->prepare("UPDATE cuenta_movimientos
                SET account_id = ?, tipo = ?, monto = ?, monto_cop = ?, fecha = ?, inversion_ref = ?, notas = ?
                WHERE id = ? AND user_id = ?");
            $movementUpdate->execute([$accountId, $movementType, $amount, $amountCop, $date, $symbol, $note, $movementId, $userId]);
        }
        $tradeUpdate = $pdo->prepare("UPDATE acciones_usa_operaciones
            SET account_id = ?, mercado = ?, moneda = ?, simbolo = ?, empresa = ?, tipo = ?, cantidad = ?, precio = ?,
                comision = ?, monto_cop = ?, tasa_cop = ?, movimiento_id = ?, fecha = ?
            WHERE id = ? AND user_id = ?");
        $tradeUpdate->execute([
            $accountId, $market, $currency, $symbol, $name, $type, $quantity, $price, $fees,
            $amountCop, $rateCop, $movementId ?: null, $date, $id, $userId,
        ]);
        $pdo->commit();
        echo json_encode(['success' => true]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ($e instanceof InvalidArgumentException) {
            http_response_code(400);
            echo json_encode(['error' => $e->getMessage()]);
            return;
        }
        error_log('Error al editar operación de acción: ' . $e->getMessage());
        http_response_code(500);
        echo json_encode(['error' => 'No se pudo editar la operación.']);
    }
}

function isValidTradeDate($date) {
    if (!is_string($date)) return false;
    $parsed = DateTime::createFromFormat('!Y-m-d', (string)$date);
    return $parsed && $parsed->format('Y-m-d') === $date;
}

function isMarketCurrency($market, $currency) {
    if ($market === 'usa') return $currency === 'USD';
    if ($market === 'colombia') return $currency === 'COP';
    return $market === 'europa' && in_array($currency, ['EUR', 'GBP', 'CHF', 'DKK', 'NOK', 'SEK', 'PLN'], true);
}

function addDividend($pdo, $userId, $data) {
    $symbolInput = $data['simbolo'] ?? '';
    $accountInput = $data['account_id'] ?? null;
    $grossInput = $data['bruto'] ?? $data['bruto_usd'] ?? null;
    $withholdingInput = $data['retencion'] ?? $data['retencion_usd'] ?? 0;
    $dateInput = $data['fecha'] ?? date('Y-m-d');
    $notesInput = $data['notas'] ?? '';
    $symbol = is_string($symbolInput) ? strtoupper(trim($symbolInput)) : '';
    $accountId = is_numeric($accountInput) ? (int)$accountInput : 0;
    $gross = is_numeric($grossInput) ? round((float)$grossInput, 2) : 0;
    $withholding = is_numeric($withholdingInput) ? round((float)$withholdingInput, 2) : -1;
    $date = is_string($dateInput) ? $dateInput : '';
    $notes = is_string($notesInput) ? trim($notesInput) : '';
    $marketInput = $data['mercado'] ?? 'usa';
    $market = is_string($marketInput) ? strtolower(trim($marketInput)) : '';
    $currencyInput = $data['moneda'] ?? 'USD';
    $currency = is_string($currencyInput) ? strtoupper(trim($currencyInput)) : '';
    if (!preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) || $accountId <= 0 ||
        $gross <= 0 || $withholding < 0 || $withholding > $gross || !isValidTradeDate($date) ||
        !isMarketCurrency($market, $currency)) {
        http_response_code(400);
        echo json_encode(['error' => 'Indica mercado, ticker Yahoo, cuenta y valores válidos para registrar el dividendo.']);
        return;
    }

    $stmt = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$accountId, $userId]);
    if ($stmt->fetchColumn() !== $currency) {
        http_response_code(400);
        echo json_encode(['error' => "Selecciona una cuenta en {$currency} para registrar el dividendo."]);
        return;
    }

    try {
        $rate = getExchangeRate($pdo, $currency, 'COP');
        $net = round($gross - $withholding, 2);
        $netCop = round($net * $rate, 2);
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("INSERT INTO acciones_usa_dividendos
            (user_id, account_id, mercado, moneda, simbolo, bruto_usd, retencion_usd, neto_usd, monto_cop, tasa_usd_cop, fecha, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $market, $currency, $symbol, $gross, $withholding, $net, $netCop, $rate, $date, $notes ?: null]);
        if ($net > 0) {
            $description = "Dividendo {$symbol}; bruto {$currency} {$gross}; retención {$currency} {$withholding}; tasa {$currency}/COP {$rate}";
            $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos
                (user_id, account_id, tipo, monto, monto_cop, fecha, inversion_ref, notas)
                VALUES (?, ?, 'deposito', ?, ?, ?, ?, ?)");
            $stmt->execute([$userId, $accountId, $net, $netCop, $date, $symbol, $description]);
        }
        $pdo->commit();
        http_response_code(201);
        echo json_encode([
            'success' => true, 'bruto' => $gross, 'retencion' => $withholding,
            'neto' => $net, 'moneda' => $currency, 'tasa_moneda_cop' => $rate
        ]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}
