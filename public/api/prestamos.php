<?php
require_once 'config.php';
require_once __DIR__ . '/lib/prestamos_engine.php';

session_start();
if (!isset($_SESSION['authenticated']) || $_SESSION['authenticated'] !== true) {
    http_response_code(401);
    echo json_encode(['error' => 'No autenticado']);
    exit();
}
// Permite que las consultas paralelas de esta sesión se ejecuten a la vez.
session_write_close();

header('Content-Type: application/json; charset=utf-8');

const DIAS_SIN_INTERES = PV_DIAS_SIN_INTERES_DEFAULT;
const DIAS_COMERCIALES_MES = PV_DIAS_COMERCIALES_MES;
const DIAS_GRACIA_MORA = PV_DIAS_GRACIA_DEFAULT;

ensureTables();

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

switch ($method) {
    case 'GET':
        if ($action === 'metrics') getMetrics();
        elseif ($action === 'clientes') getClientes();
        elseif ($action === 'alertas') getAlertas();
        elseif ($action === 'config') getPrestamosConfig();
        elseif ($action === 'pagos' && isset($_GET['id'])) getPagosPrestamo(intval($_GET['id']));
        elseif ($action === 'tabla' && isset($_GET['id'])) getTablaAmortizacion(intval($_GET['id']));
        elseif ($action === 'liquidacion' && isset($_GET['id'])) getLiquidacion(intval($_GET['id']), $_GET['fecha'] ?? null);
        elseif ($action === 'previsualizar_pago' && isset($_GET['id'])) getPreviewPago(intval($_GET['id']), $_GET['monto'] ?? null, $_GET['fecha'] ?? null);
        else getPrestamos();
        break;

    case 'POST':
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
        if ($action === 'pago') addPago($data);
        elseif ($action === 'cliente') addCliente($data);
        elseif ($action === 'preview_cesion') previewCesion($data);
        elseif ($action === 'comprar_cartera') comprarCartera($data);
        elseif ($action === 'simular_decision') simularDecision($data);
        elseif ($action === 'castigar') castigarPrestamo($data);
        elseif ($action === 'calcular_refinanciacion') calcularRefinanciacion($data);
        elseif ($action === 'ejecutar_refinanciacion') ejecutarRefinanciacion($data);
        else addPrestamo($data);
        break;

    case 'PUT':
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
        if ($action === 'cliente') updateCliente($data);
        else updatePrestamo($data);
        break;

    case 'DELETE':
        $data = json_decode(file_get_contents('php://input'), true) ?? [];
        if ($action === 'pago') deletePago($data);
        elseif ($action === 'cliente') deleteCliente($data);
        else deletePrestamo($data);
        break;

    default:
        http_response_code(405);
        echo json_encode(['error' => 'Método no permitido']);
}

function safeAlter(PDO $pdo, string $sql): void {
    try {
        $pdo->exec($sql);
    } catch (Throwable $e) {
        // Migración idempotente: la columna o índice ya existe
    }
}

function ensureTables(): void {
    global $pdo;

    $pdo->exec("CREATE TABLE IF NOT EXISTS prestamo_clientes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        nombre VARCHAR(150) NOT NULL,
        tipo_persona ENUM('natural','empresa') NOT NULL DEFAULT 'natural',
        documento VARCHAR(50) NULL,
        telefono VARCHAR(40) NULL,
        email VARCHAR(150) NULL,
        direccion VARCHAR(255) NULL,
        cupo_maximo DECIMAL(14,2) NULL DEFAULT NULL,
        notas TEXT NULL,
        activo TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_cliente_user_nombre (user_id, nombre)
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS prestamos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        cliente_id INT NULL,
        prestatario VARCHAR(150) NOT NULL,
        monto_original DECIMAL(12,2) NOT NULL,
        tasa_mensual DECIMAL(6,4) NOT NULL,
        tasa_mora_mensual DECIMAL(6,4) NULL DEFAULT NULL,
        comision DECIMAL(12,2) DEFAULT 0.00,
        comision_tipo ENUM('diferida','descontada') NOT NULL DEFAULT 'diferida',
        num_cuotas INT NOT NULL,
        modalidad ENUM('amortizacion','solo_interes','pago_unico') NOT NULL DEFAULT 'amortizacion',
        periodicidad ENUM('mensual','quincenal','semanal') NOT NULL DEFAULT 'mensual',
        linea_credito ENUM('comercial','consumo','puente','cartera_adquirida') NOT NULL DEFAULT 'comercial',
        tipo_origen ENUM('originacion_propia','compra_cartera') NOT NULL DEFAULT 'originacion_propia',
        cedente VARCHAR(150) NULL,
        fecha_cesion DATE NULL,
        valor_compra_cartera DECIMAL(12,2) NULL,
        capital_cedido DECIMAL(12,2) NULL,
        interes_cesion DECIMAL(12,2) DEFAULT 0.00,
        dias_gracia INT NOT NULL DEFAULT 5,
        dias_sin_interes INT NOT NULL DEFAULT 10,
        garantia_tipo ENUM('ninguna','pagare','codeudor','prenda','hipoteca','otro') NOT NULL DEFAULT 'ninguna',
        garantia_detalle TEXT NULL,
        cuenta_movimiento_id INT NULL,
        fecha_inicio DATE NOT NULL,
        notas TEXT NULL,
        estado ENUM('activo','pagado','vencido','refinanciado','castigado') DEFAULT 'activo',
        prestamo_original_id INT NULL,
        refinanciado TINYINT(1) NOT NULL DEFAULT 0,
        fecha_refinanciacion DATE NULL,
        intereses_capitalizados DECIMAL(12,2) DEFAULT 0.00,
        saldo_original DECIMAL(12,2) NULL,
        tasa_refinanciada DECIMAL(6,4) NULL,
        plazo_original INT NULL,
        perdon_intereses DECIMAL(12,2) DEFAULT 0.00,
        fecha_castigo DATE NULL,
        motivo_castigo TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )");

    // Migraciones idempotentes sobre tablas prestamos existentes
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN comision DECIMAL(12,2) DEFAULT 0.00");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN cliente_id INT NULL AFTER user_id");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN tasa_mora_mensual DECIMAL(6,4) NULL DEFAULT NULL AFTER tasa_mensual");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN comision_tipo ENUM('diferida','descontada') NOT NULL DEFAULT 'diferida' AFTER comision");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN modalidad ENUM('amortizacion','solo_interes','pago_unico') NOT NULL DEFAULT 'amortizacion' AFTER num_cuotas");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN periodicidad ENUM('mensual','quincenal','semanal') NOT NULL DEFAULT 'mensual' AFTER modalidad");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN linea_credito ENUM('comercial','consumo','puente','cartera_adquirida') NOT NULL DEFAULT 'comercial' AFTER periodicidad");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN tipo_origen ENUM('originacion_propia','compra_cartera') NOT NULL DEFAULT 'originacion_propia' AFTER linea_credito");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN cedente VARCHAR(150) NULL AFTER tipo_origen");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN fecha_cesion DATE NULL AFTER cedente");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN valor_compra_cartera DECIMAL(12,2) NULL AFTER fecha_cesion");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN capital_cedido DECIMAL(12,2) NULL AFTER valor_compra_cartera");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN interes_cesion DECIMAL(12,2) DEFAULT 0.00 AFTER capital_cedido");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN dias_gracia INT NOT NULL DEFAULT 5 AFTER interes_cesion");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN dias_sin_interes INT NOT NULL DEFAULT 10 AFTER dias_gracia");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN garantia_tipo ENUM('ninguna','pagare','codeudor','prenda','hipoteca','otro') NOT NULL DEFAULT 'ninguna' AFTER dias_sin_interes");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN garantia_detalle TEXT NULL AFTER garantia_tipo");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN cuenta_movimiento_id INT NULL AFTER garantia_detalle");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN prestamo_original_id INT NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN refinanciado TINYINT(1) NOT NULL DEFAULT 0");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN fecha_refinanciacion DATE NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN intereses_capitalizados DECIMAL(12,2) DEFAULT 0.00");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN saldo_original DECIMAL(12,2) NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN tasa_refinanciada DECIMAL(6,4) NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN plazo_original INT NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN perdon_intereses DECIMAL(12,2) DEFAULT 0.00");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN fecha_castigo DATE NULL");
    safeAlter($pdo, "ALTER TABLE prestamos ADD COLUMN motivo_castigo TEXT NULL");
    safeAlter($pdo, "ALTER TABLE prestamos MODIFY COLUMN estado ENUM('activo','pagado','vencido','refinanciado','castigado') DEFAULT 'activo'");

    $pdo->exec("CREATE TABLE IF NOT EXISTS prestamo_pagos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        prestamo_id INT NOT NULL,
        monto DECIMAL(12,2) NOT NULL,
        tipo_pago ENUM('cuota','abono_capital','mixto','liquidacion','cesion_previa') NOT NULL DEFAULT 'cuota',
        estrategia_abono ENUM('ninguna','reducir_plazo','reducir_cuota') NOT NULL DEFAULT 'ninguna',
        monto_capital DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        monto_abono_extra DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        monto_cuota_aplicado DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        monto_interes DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        monto_mora DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        monto_comision DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        mov_capital_id INT NULL,
        mov_interes_id INT NULL,
        fecha DATE NOT NULL,
        notas TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (prestamo_id) REFERENCES prestamos(id) ON DELETE CASCADE
    )");

    safeAlter($pdo, "ALTER TABLE prestamo_pagos MODIFY COLUMN tipo_pago ENUM('cuota','abono_capital','mixto','liquidacion','cesion_previa') NOT NULL DEFAULT 'cuota'");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN tipo_pago ENUM('cuota','abono_capital','mixto','liquidacion','cesion_previa') NOT NULL DEFAULT 'cuota' AFTER monto");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN estrategia_abono ENUM('ninguna','reducir_plazo','reducir_cuota') NOT NULL DEFAULT 'ninguna' AFTER tipo_pago");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_capital DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER estrategia_abono");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_abono_extra DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER monto_capital");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_cuota_aplicado DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER monto_abono_extra");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_interes DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER monto_capital");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_mora DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER monto_interes");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN monto_comision DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER monto_mora");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN mov_capital_id INT NULL AFTER monto_comision");
    safeAlter($pdo, "ALTER TABLE prestamo_pagos ADD COLUMN mov_interes_id INT NULL AFTER mov_capital_id");

    $pdo->exec("CREATE TABLE IF NOT EXISTS cuotas_prestamo (
        id INT AUTO_INCREMENT PRIMARY KEY,
        prestamo_id INT NOT NULL,
        numero_cuota INT NOT NULL,
        fecha_vencimiento DATE NOT NULL,
        monto_total DECIMAL(12,2) NOT NULL,
        capital DECIMAL(12,2) NOT NULL,
        interes DECIMAL(12,2) NOT NULL,
        saldo_restante DECIMAL(12,2) NOT NULL,
        estado ENUM('pendiente','pagada','parcial') NOT NULL DEFAULT 'pendiente',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (prestamo_id) REFERENCES prestamos(id) ON DELETE CASCADE
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS cuenta_movimientos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        tipo ENUM('deposito','retiro','rendimiento','interes_prestamo','gasto','nomina','ingreso_esperado') NOT NULL,
        monto DECIMAL(12,2) NOT NULL,
        fecha DATE NOT NULL,
        notas TEXT NULL,
        inversion_ref VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )");
    safeAlter($pdo, "ALTER TABLE cuenta_movimientos MODIFY COLUMN tipo ENUM('deposito','retiro','rendimiento','interes_prestamo','gasto','nomina','ingreso_esperado') NOT NULL");

    $pdo->exec("CREATE TABLE IF NOT EXISTS cuenta_config (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL UNIQUE,
        nombre_banco VARCHAR(100) DEFAULT 'Cuenta Alto Rendimiento',
        tasa_rendimiento DECIMAL(5,2) DEFAULT 8.00,
        porcentaje_salario DECIMAL(5,2) DEFAULT 0.00,
        ibc_ea DECIMAL(6,2) DEFAULT 19.51,
        tasa_usura_ea DECIMAL(6,2) DEFAULT 29.27,
        participacion_usuario DECIMAL(5,2) DEFAULT 50.00,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )");
    safeAlter($pdo, "ALTER TABLE cuenta_config ADD COLUMN porcentaje_salario DECIMAL(5,2) DEFAULT 0.00");
    safeAlter($pdo, "ALTER TABLE cuenta_config ADD COLUMN ibc_ea DECIMAL(6,2) DEFAULT 19.51");
    safeAlter($pdo, "ALTER TABLE cuenta_config ADD COLUMN tasa_usura_ea DECIMAL(6,2) DEFAULT 29.27");
    safeAlter($pdo, "ALTER TABLE cuenta_config ADD COLUMN participacion_usuario DECIMAL(5,2) DEFAULT 50.00");

    // Backfill idempotente: enlazar prestatarios existentes sin cliente_id
    try {
        $pdo->exec("INSERT IGNORE INTO prestamo_clientes (user_id, nombre)
            SELECT DISTINCT user_id, TRIM(prestatario)
            FROM prestamos
            WHERE cliente_id IS NULL AND TRIM(prestatario) <> ''");
        $pdo->exec("UPDATE prestamos p
            JOIN prestamo_clientes c ON c.user_id = p.user_id AND c.nombre = TRIM(p.prestatario)
            SET p.cliente_id = c.id
            WHERE p.cliente_id IS NULL");
    } catch (Throwable $e) {
        // Ignorar si hay colisiones puntuales de collation
    }
}

function cargarPagosPorPrestamos(PDO $pdo, int $userId, array $prestamoIds): array {
    if (empty($prestamoIds)) return [];
    $ids = array_values(array_unique(array_map('intval', $prestamoIds)));
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $pdo->prepare("
        SELECT * FROM prestamo_pagos
        WHERE user_id = ? AND prestamo_id IN ($placeholders)
        ORDER BY fecha ASC, id ASC
    ");
    $stmt->execute(array_merge([$userId], $ids));
    $grouped = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $grouped[intval($row['prestamo_id'])][] = $row;
    }
    return $grouped;
}

function resolverOCrearClienteId(PDO $pdo, int $userId, ?int $clienteId, string $nombrePrestatario): array {
    $nombreLimpio = trim($nombrePrestatario);
    if ($clienteId && $clienteId > 0) {
        $stmt = $pdo->prepare("SELECT id, nombre FROM prestamo_clientes WHERE id = ? AND user_id = ?");
        $stmt->execute([$clienteId, $userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            return [intval($row['id']), $row['nombre']];
        }
    }

    if ($nombreLimpio === '') {
        return [null, ''];
    }

    $stmt = $pdo->prepare("SELECT id, nombre FROM prestamo_clientes WHERE user_id = ? AND nombre = ? LIMIT 1");
    $stmt->execute([$userId, $nombreLimpio]);
    $existente = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($existente) {
        return [intval($existente['id']), $existente['nombre']];
    }

    $ins = $pdo->prepare("INSERT INTO prestamo_clientes (user_id, nombre) VALUES (?, ?)");
    $ins->execute([$userId, $nombreLimpio]);
    return [intval($pdo->lastInsertId()), $nombreLimpio];
}

function obtenerCuentaConfig(PDO $pdo, int $userId): array {
    $stmt = $pdo->prepare("SELECT * FROM cuenta_config WHERE user_id = ? LIMIT 1");
    $stmt->execute([$userId]);
    $cfg = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$cfg) {
        return [
            'nombre_banco' => 'Cuenta Alto Rendimiento',
            'tasa_rendimiento' => 8.00,
            'porcentaje_salario' => 0.00,
            'ibc_ea' => PV_IBC_EA_DEFAULT,
            'tasa_usura_ea' => PV_USURA_EA_DEFAULT,
            'participacion_usuario' => 50.00,
        ];
    }
    return $cfg;
}

function getPrestamosConfig(): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $cfg = obtenerCuentaConfig($pdo, $userId);
    $ibcEA = floatval($cfg['ibc_ea'] ?? PV_IBC_EA_DEFAULT);
    $usuraEA = floatval($cfg['tasa_usura_ea'] ?? round($ibcEA * 1.5, 2));
    echo json_encode([
        'tasa_rendimiento' => floatval($cfg['tasa_rendimiento'] ?? 8.0),
        'porcentaje_salario' => floatval($cfg['porcentaje_salario'] ?? 0.0),
        'ibc_ea' => $ibcEA,
        'tasa_usura_ea' => $usuraEA,
        'tasa_usura_mensual' => pvEASimpleAMensual($usuraEA),
        'tasa_civil_ea' => PV_CIVIL_EA_DEFAULT,
        'tasa_civil_mensual' => pvEASimpleAMensual(PV_CIVIL_EA_DEFAULT),
        'participacion_usuario' => floatval($cfg['participacion_usuario'] ?? 50.0),
    ]);
}

function getPreviewPago(int $id, ?string $montoRaw, ?string $fecha): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $monto = is_numeric($montoRaw) ? round(floatval($montoRaw), 2) : 0.0;
    $fecha = $fecha ?: date('Y-m-d');
    if ($monto <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) {
        http_response_code(400);
        echo json_encode(['error' => 'Monto o fecha inválidos']);
        return;
    }

    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$prestamo) {
        http_response_code(404);
        echo json_encode(['error' => 'Préstamo no encontrado']);
        return;
    }
    if (in_array($prestamo['estado'], ['refinanciado', 'castigado'], true)) {
        http_response_code(400);
        echo json_encode(['error' => 'No se pueden registrar pagos en un préstamo ' . $prestamo['estado']]);
        return;
    }

    $pagos = cargarPagosPorPrestamos($pdo, $userId, [$id])[$id] ?? [];
    $estado = pvCalcularEstadoPrestamo($prestamo, $pagos, $fecha);
    $tipoPago = $monto + 0.01 >= floatval($estado['monto_liquidacion_con_mora'])
        ? 'liquidacion'
        : 'cuota';
    $desglose = pvCalcularDesglosePago($prestamo, $estado, $monto, $tipoPago);
    $tieneCuota = $desglose['monto_cuota_aplicado'] > 0.01;
    $tieneAbonoExtra = $desglose['monto_abono_extra'] > 0.01;
    if ($tipoPago !== 'liquidacion') {
        $tipoPago = $tieneCuota && $tieneAbonoExtra
            ? 'mixto'
            : ($tieneAbonoExtra ? 'abono_capital' : 'cuota');
    }

    echo json_encode([
        'monto_solicitado' => $monto,
        'fecha' => $fecha,
        'tipo_pago' => $tipoPago,
        'monto_cuota' => $desglose['monto_cuota_aplicado'],
        'monto_capital_cuota' => round(max(0.0, $desglose['monto_capital'] - $desglose['monto_abono_extra']), 2),
        'monto_capital' => $desglose['monto_capital'],
        'monto_abono_extra' => $desglose['monto_abono_extra'],
        'monto_interes' => $desglose['monto_interes'],
        'monto_mora' => $desglose['monto_mora'],
        'monto_comision' => $desglose['monto_comision'],
        'saldo_capital_restante' => round(max(0.0, floatval($estado['saldo_capital']) - $desglose['monto_capital']), 2),
    ]);
}

function getPrestamos(): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    $where = ["p.user_id = ?"];
    $params = [$userId];

    if (!empty($_GET['estado'])) {
        $estado = $_GET['estado'];
        if (in_array($estado, ['activo', 'pagado', 'vencido', 'refinanciado', 'castigado'], true)) {
            $where[] = "p.estado = ?";
            $params[] = $estado;
        }
    }
    if (!empty($_GET['cliente_id'])) {
        $where[] = "p.cliente_id = ?";
        $params[] = intval($_GET['cliente_id']);
    }
    if (!empty($_GET['tipo_origen'])) {
        $where[] = "p.tipo_origen = ?";
        $params[] = $_GET['tipo_origen'];
    }
    if (!empty($_GET['linea_credito'])) {
        $where[] = "p.linea_credito = ?";
        $params[] = $_GET['linea_credito'];
    }
    if (!empty($_GET['q'])) {
        $q = '%' . trim($_GET['q']) . '%';
        $where[] = "(p.prestatario LIKE ? OR p.notas LIKE ? OR p.garantia_detalle LIKE ? OR p.cedente LIKE ?)";
        array_push($params, $q, $q, $q, $q);
    }

    $sql = "
        SELECT p.*, COALESCE(c.nombre, p.prestatario) AS prestatario, c.documento AS cliente_documento, c.telefono AS cliente_telefono
        FROM prestamos p
        LEFT JOIN prestamo_clientes c ON c.id = p.cliente_id AND c.user_id = p.user_id
        WHERE " . implode(' AND ', $where) . "
        ORDER BY p.fecha_inicio DESC, p.id DESC
    ";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $prestamos = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $ids = array_column($prestamos, 'id');
    $pagosPorPrestamo = cargarPagosPorPrestamos($pdo, $userId, $ids);
    $cfg = obtenerCuentaConfig($pdo, $userId);
    $usuraEA = floatval($cfg['tasa_usura_ea'] ?? PV_USURA_EA_DEFAULT);
    $hoy = date('Y-m-d');

    $resultado = array_map(function ($prestamo) use ($pagosPorPrestamo, $hoy, $usuraEA) {
        $pagos = $pagosPorPrestamo[intval($prestamo['id'])] ?? [];
        $enr = pvEnriquecerPrestamo($prestamo, $pagos, $hoy, $usuraEA);
        $enr['num_pagos'] = count(array_filter($pagos, fn($pg) => ($pg['tipo_pago'] ?? 'cuota') !== 'cesion_previa'));
        return $enr;
    }, $prestamos);

    if (!empty($_GET['solo_mora'])) {
        $resultado = array_values(array_filter($resultado, fn($p) => !empty($p['en_mora'])));
    }

    echo json_encode($resultado);
}

function getTablaAmortizacion(int $id): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$prestamo) {
        http_response_code(404);
        echo json_encode(['error' => 'No encontrado']);
        return;
    }

    $pagosMap = cargarPagosPorPrestamos($pdo, $userId, [$id]);
    $pagos = $pagosMap[$id] ?? [];
    $hoy = date('Y-m-d');
    $estado = pvCalcularEstadoPrestamo($prestamo, $pagos, $hoy);

    $cuotasPagadas = $estado['proxima_cuota']
        ? intval($estado['proxima_cuota']['cuota_num']) - 1
        : count($estado['tabla']);

    echo json_encode([
        'prestamo' => $prestamo,
        'tabla' => $estado['tabla'],
        'cuotas_pagadas' => $cuotasPagadas,
        'abono_cuota_actual' => $estado['abono_cuota_actual'],
        'pagos' => $pagos,
    ]);
}

function getPagosPrestamo(int $id): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$prestamo) {
        http_response_code(404);
        echo json_encode(['error' => 'Préstamo no encontrado']);
        return;
    }

    $stmtP = $pdo->prepare("SELECT * FROM prestamo_pagos WHERE prestamo_id = ? AND user_id = ? ORDER BY fecha DESC, id DESC");
    $stmtP->execute([$id, $userId]);
    $pagos = $stmtP->fetchAll(PDO::FETCH_ASSOC);
    echo json_encode(pvAnotarDesglosesLegacy($prestamo, $pagos, date('Y-m-d')));
}

function getLiquidacion(int $id, ?string $fecha): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$prestamo) {
        http_response_code(404);
        echo json_encode(['error' => 'No encontrado']);
        return;
    }

    $pagosMap = cargarPagosPorPrestamos($pdo, $userId, [$id]);
    $pagos = $pagosMap[$id] ?? [];
    $cfg = obtenerCuentaConfig($pdo, $userId);
    $usuraEA = floatval($cfg['tasa_usura_ea'] ?? PV_USURA_EA_DEFAULT);
    $fechaEvaluacion = $fecha ?: date('Y-m-d');
    $estado = pvCalcularEstadoPrestamo($prestamo, $pagos, $fechaEvaluacion, $usuraEA);

    echo json_encode([
        'fecha' => $fechaEvaluacion,
        'saldo_capital' => $estado['saldo_capital'],
        'interes_liquidacion' => $estado['interes_liquidacion'],
        'monto_liquidacion' => $estado['monto_liquidacion'],
        'interes_mora' => $estado['interes_mora'],
        'monto_liquidacion_con_mora' => $estado['monto_liquidacion_con_mora'],
        'dias_desde_inicio' => $estado['dias_desde_inicio'],
        'dias_atraso' => $estado['dias_atraso'],
        'en_mora' => $estado['en_mora'],
        'en_gracia' => $estado['en_gracia'],
    ]);
}

function getMetrics(): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE user_id = ?");
    $stmt->execute([$userId]);
    $prestamos = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $pagosPorPrestamo = cargarPagosPorPrestamos($pdo, $userId, array_column($prestamos, 'id'));
    $cfg = obtenerCuentaConfig($pdo, $userId);
    $usuraEA = floatval($cfg['tasa_usura_ea'] ?? PV_USURA_EA_DEFAULT);
    $hoy = date('Y-m-d');

    $totalPrestado = 0.0;
    $totalRecuperado = 0.0;
    $capitalEnCalle = 0.0;
    $carteraLiquidacion = 0.0;
    $carteraLiquidacionConMora = 0.0;
    $totalInteresRecibido = 0.0;
    $interesEnCartera = 0.0;
    $totalMoraPorCobrar = 0.0;
    $capitalEnMora = 0.0;
    $totalCastigado = 0.0;
    $numActivos = 0;
    $numEnMora = 0;
    $numEnGracia = 0;
    $numCastigados = 0;
    $numCompraCartera = 0;
    $sumaTasaPonderada = 0.0;

    $aging = [
        'al_dia' => 0,
        'en_gracia' => 0,
        'mora_1_30' => 0,
        'mora_31_60' => 0,
        'mora_61_90' => 0,
        'mora_mas_90' => 0,
    ];

    foreach ($prestamos as $p) {
        $pagos = $pagosPorPrestamo[intval($p['id'])] ?? [];
        $e = pvCalcularEstadoPrestamo($p, $pagos, $hoy, $usuraEA);
        $estadoRaw = $p['estado'] ?? 'activo';

        // No duplicar capital colocado en préstamos hijos de una refinanciación
        if (empty($p['prestamo_original_id'])) {
            $totalPrestado += $e['base_inversion'];
        }
        if (($p['tipo_origen'] ?? 'originacion_propia') === 'compra_cartera') {
            $numCompraCartera++;
        }

        $totalRecuperado += $e['total_pagado_holding'];
        $totalInteresRecibido += $e['interes_pagado_holding'];

        // Si la comisión fue descontada al desembolso en originación propia, es utilidad realizada
        if (($p['comision_tipo'] ?? 'diferida') === 'descontada' && floatval($p['comision'] ?? 0) > 0 && ($p['tipo_origen'] ?? 'originacion_propia') === 'originacion_propia') {
            $totalInteresRecibido += floatval($p['comision']);
        }

        if ($estadoRaw === 'castigado') {
            $numCastigados++;
            $totalCastigado += $e['saldo_capital'];
            continue;
        }

        if ($estadoRaw === 'refinanciado' || $estadoRaw === 'pagado') {
            continue;
        }

        $numActivos++;
        $capitalEnCalle += $e['saldo_capital'];
        $carteraLiquidacion += $e['monto_liquidacion'];
        $carteraLiquidacionConMora += $e['monto_liquidacion_con_mora'];
        $interesEnCartera += $e['interes_liquidacion'];
        $totalMoraPorCobrar += $e['interes_mora'];
        $sumaTasaPonderada += ($e['saldo_capital'] * floatval($p['tasa_mensual'] ?? 0));

        if ($e['en_mora']) {
            $numEnMora++;
            $capitalEnMora += $e['saldo_capital'];
        } elseif ($e['en_gracia']) {
            $numEnGracia++;
        }

        if (isset($aging[$e['aging_bucket']])) {
            $aging[$e['aging_bucket']]++;
        }
    }

    $tasaPromedioMensual = $capitalEnCalle > 0 ? round($sumaTasaPonderada / $capitalEnCalle, 2) : 0.0;
    $indiceMorosidad = $capitalEnCalle > 0 ? round(($capitalEnMora / $capitalEnCalle) * 100.0, 2) : 0.0;

    echo json_encode([
        'total_prestado' => round($totalPrestado, 2),
        'total_recuperado' => round($totalRecuperado, 2),
        'capital_en_calle' => round(max(0.0, $capitalEnCalle), 2),
        'cartera_liquidacion' => round($carteraLiquidacion, 2),
        'cartera_liquidacion_con_mora' => round($carteraLiquidacionConMora, 2),
        'num_prestamos_activos' => $numActivos,
        'num_en_mora' => $numEnMora,
        'num_en_gracia' => $numEnGracia,
        'num_castigados' => $numCastigados,
        'num_compra_cartera' => $numCompraCartera,
        'total_interes_recibido' => round($totalInteresRecibido, 2),
        'interes_en_cartera' => round($interesEnCartera, 2),
        'total_mora_por_cobrar' => round($totalMoraPorCobrar, 2),
        'capital_en_mora' => round($capitalEnMora, 2),
        'indice_morosidad_pct' => $indiceMorosidad,
        'total_castigado' => round($totalCastigado, 2),
        'tasa_promedio_ponderada_mensual' => $tasaPromedioMensual,
        'tasa_promedio_ponderada_ea' => pvCalcularTasaEA($tasaPromedioMensual),
        'aging' => $aging,
    ]);
}

function getAlertas(): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $stmt = $pdo->prepare("
        SELECT p.*, COALESCE(c.nombre, p.prestatario) AS prestatario
        FROM prestamos p
        LEFT JOIN prestamo_clientes c ON c.id = p.cliente_id AND c.user_id = p.user_id
        WHERE p.user_id = ? AND p.estado IN ('activo','vencido')
        ORDER BY p.id DESC
    ");
    $stmt->execute([$userId]);
    $loans = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $pagosMap = cargarPagosPorPrestamos($pdo, $userId, array_column($loans, 'id'));
    $hoy = date('Y-m-d');

    $mora = [];
    $gracia = [];
    $proximos = [];

    foreach ($loans as $l) {
        $pagos = $pagosMap[intval($l['id'])] ?? [];
        $enr = pvEnriquecerPrestamo($l, $pagos, $hoy);
        if (($l['modalidad'] ?? 'amortizacion') === 'solo_interes' || empty($enr['proxima_cuota'])) {
            continue;
        }
        $prox = $enr['proxima_cuota'];
        $pend = floatval($enr['pendiente_cuota']);
        if ($pend <= 0.01) continue;

        if ($enr['en_mora']) {
            $mora[] = [
                'id' => intval($l['id']),
                'prestatario' => $enr['prestatario'],
                'cuota_num' => intval($prox['cuota_num']),
                'fecha_vencimiento' => $prox['fecha_vencimiento'],
                'monto_pendiente' => $pend,
                'interes_mora' => $enr['interes_mora'],
                'total_con_mora' => $enr['cuota_con_mora'],
                'dias_atraso' => $enr['dias_atraso'],
            ];
        } elseif ($enr['en_gracia']) {
            $gracia[] = [
                'id' => intval($l['id']),
                'prestatario' => $enr['prestatario'],
                'cuota_num' => intval($prox['cuota_num']),
                'fecha_vencimiento' => $prox['fecha_vencimiento'],
                'monto_pendiente' => $pend,
                'dias_atraso' => $enr['dias_atraso'],
                'dias_gracia_restantes' => $enr['dias_gracia_restantes'],
            ];
        } else {
            $diasParaVencer = pvDiffDays($hoy, $prox['fecha_vencimiento']);
            if ($diasParaVencer <= 7 && $prox['fecha_vencimiento'] >= $hoy) {
                $proximos[] = [
                    'id' => intval($l['id']),
                    'prestatario' => $enr['prestatario'],
                    'cuota_num' => intval($prox['cuota_num']),
                    'fecha_vencimiento' => $prox['fecha_vencimiento'],
                    'monto_pendiente' => $pend,
                    'dias_para_vencer' => $diasParaVencer,
                ];
            }
        }
    }

    echo json_encode([
        'mora' => $mora,
        'gracia' => $gracia,
        'proximos' => $proximos,
        'summary' => [
            'count_mora' => count($mora),
            'count_gracia' => count($gracia),
            'count_proximos' => count($proximos),
        ],
    ]);
}

// ===================== CLIENTES (CRM CREDITICIO) =====================

function getClientes(): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $stmt = $pdo->prepare("SELECT * FROM prestamo_clientes WHERE user_id = ? ORDER BY nombre ASC");
    $stmt->execute([$userId]);
    $clientes = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $stmtP = $pdo->prepare("SELECT * FROM prestamos WHERE user_id = ?");
    $stmtP->execute([$userId]);
    $prestamos = $stmtP->fetchAll(PDO::FETCH_ASSOC);
    $pagosMap = cargarPagosPorPrestamos($pdo, $userId, array_column($prestamos, 'id'));
    $hoy = date('Y-m-d');

    $stats = [];
    foreach ($prestamos as $p) {
        $cid = intval($p['cliente_id'] ?? 0);
        if ($cid <= 0) continue;
        if (!isset($stats[$cid])) {
            $stats[$cid] = [
                'num_total' => 0,
                'num_activos' => 0,
                'num_en_mora' => 0,
                'num_pagados' => 0,
                'total_prestado' => 0.0,
                'capital_en_calle' => 0.0,
                'interes_pagado' => 0.0,
            ];
        }
        $pagos = $pagosMap[intval($p['id'])] ?? [];
        $e = pvCalcularEstadoPrestamo($p, $pagos, $hoy);
        $stats[$cid]['num_total']++;
        if (empty($p['prestamo_original_id'])) {
            $stats[$cid]['total_prestado'] += floatval($p['monto_original']);
        }
        $stats[$cid]['interes_pagado'] += $e['interes_pagado_holding'];

        if (($p['estado'] ?? '') === 'pagado') {
            $stats[$cid]['num_pagados']++;
        } elseif (in_array($p['estado'] ?? 'activo', ['activo', 'vencido'], true)) {
            $stats[$cid]['num_activos']++;
            $stats[$cid]['capital_en_calle'] += $e['saldo_capital'];
            if ($e['en_mora']) {
                $stats[$cid]['num_en_mora']++;
            }
        }
    }

    $res = array_map(function ($c) use ($stats) {
        $cid = intval($c['id']);
        $st = $stats[$cid] ?? [
            'num_total' => 0, 'num_activos' => 0, 'num_en_mora' => 0,
            'num_pagados' => 0, 'total_prestado' => 0.0, 'capital_en_calle' => 0.0, 'interes_pagado' => 0.0,
        ];
        $cupo = $c['cupo_maximo'] !== null ? floatval($c['cupo_maximo']) : null;
        return array_merge($c, [
            'resumen' => [
                'num_total' => $st['num_total'],
                'num_activos' => $st['num_activos'],
                'num_en_mora' => $st['num_en_mora'],
                'num_pagados' => $st['num_pagados'],
                'total_prestado' => round($st['total_prestado'], 2),
                'capital_en_calle' => round($st['capital_en_calle'], 2),
                'interes_pagado' => round($st['interes_pagado'], 2),
                'cupo_disponible' => $cupo !== null ? round(max(0.0, $cupo - $st['capital_en_calle']), 2) : null,
            ],
        ]);
    }, $clientes);

    echo json_encode($res);
}

function addCliente(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $nombre = trim($data['nombre'] ?? '');
    if ($nombre === '') {
        http_response_code(400);
        echo json_encode(['error' => 'El nombre del cliente es obligatorio']);
        return;
    }

    $tipoPersona = in_array($data['tipo_persona'] ?? 'natural', ['natural', 'empresa'], true) ? $data['tipo_persona'] : 'natural';
    $cupo = isset($data['cupo_maximo']) && $data['cupo_maximo'] !== '' ? floatval($data['cupo_maximo']) : null;

    try {
        $stmt = $pdo->prepare("INSERT INTO prestamo_clientes (user_id, nombre, tipo_persona, documento, telefono, email, direccion, cupo_maximo, notas) VALUES (?,?,?,?,?,?,?,?,?)");
        $stmt->execute([
            $userId,
            $nombre,
            $tipoPersona,
            !empty($data['documento']) ? trim($data['documento']) : null,
            !empty($data['telefono']) ? trim($data['telefono']) : null,
            !empty($data['email']) ? trim($data['email']) : null,
            !empty($data['direccion']) ? trim($data['direccion']) : null,
            $cupo,
            !empty($data['notas']) ? trim($data['notas']) : null,
        ]);
        $id = intval($pdo->lastInsertId());
        $q = $pdo->prepare("SELECT * FROM prestamo_clientes WHERE id = ? AND user_id = ?");
        $q->execute([$id, $userId]);
        http_response_code(201);
        echo json_encode($q->fetch(PDO::FETCH_ASSOC));
    } catch (PDOException $e) {
        http_response_code(400);
        echo json_encode(['error' => 'No se pudo crear el cliente (¿nombre duplicado?): ' . $e->getMessage()]);
    }
}

function updateCliente(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $id = intval($data['id'] ?? 0);
    $nombre = trim($data['nombre'] ?? '');
    if (!$id || $nombre === '') {
        http_response_code(400);
        echo json_encode(['error' => 'ID y nombre son obligatorios']);
        return;
    }

    $tipoPersona = in_array($data['tipo_persona'] ?? 'natural', ['natural', 'empresa'], true) ? $data['tipo_persona'] : 'natural';
    $cupo = isset($data['cupo_maximo']) && $data['cupo_maximo'] !== '' ? floatval($data['cupo_maximo']) : null;

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("UPDATE prestamo_clientes SET nombre = ?, tipo_persona = ?, documento = ?, telefono = ?, email = ?, direccion = ?, cupo_maximo = ?, notas = ?, activo = ? WHERE id = ? AND user_id = ?");
        $stmt->execute([
            $nombre,
            $tipoPersona,
            !empty($data['documento']) ? trim($data['documento']) : null,
            !empty($data['telefono']) ? trim($data['telefono']) : null,
            !empty($data['email']) ? trim($data['email']) : null,
            !empty($data['direccion']) ? trim($data['direccion']) : null,
            $cupo,
            !empty($data['notas']) ? trim($data['notas']) : null,
            isset($data['activo']) ? intval((bool)$data['activo']) : 1,
            $id,
            $userId,
        ]);
        $pdo->prepare("UPDATE prestamos SET prestatario = ? WHERE cliente_id = ? AND user_id = ?")->execute([$nombre, $id, $userId]);
        $pdo->commit();

        $q = $pdo->prepare("SELECT * FROM prestamo_clientes WHERE id = ? AND user_id = ?");
        $q->execute([$id, $userId]);
        echo json_encode($q->fetch(PDO::FETCH_ASSOC));
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(400);
        echo json_encode(['error' => 'Error al actualizar cliente: ' . $e->getMessage()]);
    }
}

function deleteCliente(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $id = intval($data['id'] ?? 0);
    if (!$id) {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        return;
    }

    $activos = $pdo->prepare("SELECT COUNT(*) FROM prestamos WHERE cliente_id = ? AND user_id = ? AND estado IN ('activo','vencido')");
    $activos->execute([$id, $userId]);
    if (intval($activos->fetchColumn()) > 0) {
        http_response_code(400);
        echo json_encode(['error' => 'No puedes eliminar un cliente con préstamos activos']);
        return;
    }

    $pdo->prepare("UPDATE prestamos SET cliente_id = NULL WHERE cliente_id = ? AND user_id = ?")->execute([$id, $userId]);
    $pdo->prepare("DELETE FROM prestamo_clientes WHERE id = ? AND user_id = ?")->execute([$id, $userId]);
    echo json_encode(['success' => true]);
}

// ===================== ORIGINACIÓN Y EDICIÓN =====================

function addPrestamo(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $modalidad = in_array($data['modalidad'] ?? 'amortizacion', ['amortizacion', 'solo_interes', 'pago_unico'], true)
        ? $data['modalidad'] : 'amortizacion';
    $periodicidad = in_array($data['periodicidad'] ?? 'mensual', ['mensual', 'quincenal', 'semanal'], true)
        ? $data['periodicidad'] : 'mensual';
    $linea = in_array($data['linea_credito'] ?? 'comercial', ['comercial', 'consumo', 'puente', 'cartera_adquirida'], true)
        ? $data['linea_credito'] : 'comercial';
    $comisionTipo = in_array($data['comision_tipo'] ?? 'diferida', ['diferida', 'descontada'], true)
        ? $data['comision_tipo'] : 'diferida';
    $garantiaTipo = in_array($data['garantia_tipo'] ?? 'ninguna', ['ninguna', 'pagare', 'codeudor', 'prenda', 'hipoteca', 'otro'], true)
        ? $data['garantia_tipo'] : 'ninguna';

    $required = ['monto_original', 'tasa_mensual', 'fecha_inicio'];
    if ($modalidad !== 'solo_interes') {
        $required[] = 'num_cuotas';
    }
    foreach ($required as $field) {
        if (!isset($data[$field]) || $data[$field] === '') {
            http_response_code(400);
            echo json_encode(['error' => "Campo requerido: $field"]);
            return;
        }
    }

    $clienteIdInput = !empty($data['cliente_id']) ? intval($data['cliente_id']) : null;
    $prestatarioInput = trim($data['prestatario'] ?? '');
    if (!$clienteIdInput && $prestatarioInput === '') {
        http_response_code(400);
        echo json_encode(['error' => 'Prestatario o cliente_id requerido']);
        return;
    }

    $monto = floatval($data['monto_original']);
    $tasa = floatval($data['tasa_mensual']);
    $cuotas = $modalidad === 'solo_interes' ? max(1, intval($data['num_cuotas'] ?? 1)) : intval($data['num_cuotas']);
    $comision = isset($data['comision']) && $data['comision'] !== '' ? floatval($data['comision']) : 0.0;
    $tasaMora = isset($data['tasa_mora_mensual']) && $data['tasa_mora_mensual'] !== '' ? floatval($data['tasa_mora_mensual']) : null;
    $diasGracia = isset($data['dias_gracia']) && $data['dias_gracia'] !== '' ? max(0, intval($data['dias_gracia'])) : PV_DIAS_GRACIA_DEFAULT;
    $diasSinInteres = isset($data['dias_sin_interes']) && $data['dias_sin_interes'] !== '' ? max(0, intval($data['dias_sin_interes'])) : PV_DIAS_SIN_INTERES_DEFAULT;

    if ($monto <= 0 || $tasa < 0 || $cuotas <= 0 || $comision < 0 || ($tasaMora !== null && $tasaMora < 0)) {
        http_response_code(400);
        echo json_encode(['error' => 'Valores inválidos']);
        return;
    }
    if ($comisionTipo === 'descontada' && $comision >= $monto) {
        http_response_code(400);
        echo json_encode(['error' => 'La comisión descontada no puede ser mayor o igual al capital']);
        return;
    }

    try {
        $pdo->beginTransaction();

        [$clienteId, $prestatarioNombre] = resolverOCrearClienteId($pdo, $userId, $clienteIdInput, $prestatarioInput);

        $movId = null;
        if (!empty($data['registrar_en_cuenta'])) {
            $stmtMov = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, tipo, monto, fecha, inversion_ref, notas) VALUES (?, 'retiro', ?, ?, ?, ?)");
            $stmtMov->execute([$userId, $monto, $data['fecha_inicio'], $prestatarioNombre, 'Préstamo otorgado']);
            $movId = intval($pdo->lastInsertId());

            if ($comisionTipo === 'descontada' && $comision > 0) {
                $stmtCom = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, tipo, monto, fecha, inversion_ref, notas) VALUES (?, 'interes_prestamo', ?, ?, ?, ?)");
                $stmtCom->execute([$userId, $comision, $data['fecha_inicio'], $prestatarioNombre, 'Comisión descontada al desembolso']);
            }
        }

        $stmt = $pdo->prepare("INSERT INTO prestamos (
            user_id, cliente_id, prestatario, monto_original, tasa_mensual, tasa_mora_mensual,
            comision, comision_tipo, num_cuotas, modalidad, periodicidad, linea_credito,
            tipo_origen, dias_gracia, dias_sin_interes, garantia_tipo, garantia_detalle,
            cuenta_movimiento_id, fecha_inicio, notas
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'originacion_propia',?,?,?,?,?,?,?)");

        $stmt->execute([
            $userId,
            $clienteId,
            $prestatarioNombre,
            $monto,
            $tasa,
            $tasaMora,
            $comision,
            $comisionTipo,
            $cuotas,
            $modalidad,
            $periodicidad,
            $linea,
            $diasGracia,
            $diasSinInteres,
            $garantiaTipo,
            !empty($data['garantia_detalle']) ? trim($data['garantia_detalle']) : null,
            $movId,
            $data['fecha_inicio'],
            $data['notes'] ?? $data['notas'] ?? null,
        ]);

        $id = intval($pdo->lastInsertId());
        $pdo->commit();

        $stmtQ = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
        $stmtQ->execute([$id, $userId]);
        $prestamoCreado = $stmtQ->fetch(PDO::FETCH_ASSOC);
        http_response_code(201);
        echo json_encode(pvEnriquecerPrestamo($prestamoCreado, [], date('Y-m-d')));
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error al crear préstamo: ' . $e->getMessage()]);
    }
}

function updatePrestamo(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    if (empty($data['id'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        return;
    }

    $id = intval($data['id']);
    $stmtOld = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmtOld->execute([$id, $userId]);
    $old = $stmtOld->fetch(PDO::FETCH_ASSOC);
    if (!$old) {
        http_response_code(404);
        echo json_encode(['error' => 'Préstamo no encontrado']);
        return;
    }

    $required = ['prestatario', 'monto_original', 'tasa_mensual', 'num_cuotas', 'fecha_inicio'];
    foreach ($required as $field) {
        if (!isset($data[$field]) || $data[$field] === '') {
            http_response_code(400);
            echo json_encode(['error' => "Campo requerido: $field"]);
            return;
        }
    }

    $monto = floatval($data['monto_original']);
    $tasa = floatval($data['tasa_mensual']);
    $cuotas = intval($data['num_cuotas']);
    $comision = isset($data['comision']) ? floatval($data['comision']) : 0.0;

    if ($monto <= 0 || $tasa < 0 || $cuotas <= 0 || $comision < 0) {
        http_response_code(400);
        echo json_encode(['error' => 'Valores inválidos']);
        return;
    }

    $modalidad = in_array($data['modalidad'] ?? $old['modalidad'] ?? 'amortizacion', ['amortizacion', 'solo_interes', 'pago_unico'], true)
        ? ($data['modalidad'] ?? $old['modalidad'] ?? 'amortizacion') : 'amortizacion';
    $periodicidad = in_array($data['periodicidad'] ?? $old['periodicidad'] ?? 'mensual', ['mensual', 'quincenal', 'semanal'], true)
        ? ($data['periodicidad'] ?? $old['periodicidad'] ?? 'mensual') : 'mensual';

    // Proteger integridad financiera si ya hay pagos registrados en Boxwill
    $pagosCountStmt = $pdo->prepare("SELECT COUNT(*) FROM prestamo_pagos WHERE prestamo_id = ? AND user_id = ? AND tipo_pago <> 'cesion_previa'");
    $pagosCountStmt->execute([$id, $userId]);
    $tienePagos = intval($pagosCountStmt->fetchColumn()) > 0;

    if ($tienePagos) {
        $cambioEstructural = abs($monto - floatval($old['monto_original'])) > 0.01
            || abs($tasa - floatval($old['tasa_mensual'])) > 0.0001
            || $cuotas !== intval($old['num_cuotas'])
            || $modalidad !== ($old['modalidad'] ?? 'amortizacion')
            || $periodicidad !== ($old['periodicidad'] ?? 'mensual');
        if ($cambioEstructural) {
            http_response_code(400);
            echo json_encode(['error' => 'Este préstamo ya tiene pagos registrados. Usa Refinanciación o Abono a Capital para modificar términos financieros.']);
            return;
        }
    }

    $clienteIdInput = !empty($data['cliente_id']) ? intval($data['cliente_id']) : ($old['cliente_id'] ? intval($old['cliente_id']) : null);
    [$clienteId, $prestatarioNombre] = resolverOCrearClienteId($pdo, $userId, $clienteIdInput, trim($data['prestatario']));

    $tasaMora = array_key_exists('tasa_mora_mensual', $data)
        ? ($data['tasa_mora_mensual'] !== '' && $data['tasa_mora_mensual'] !== null ? floatval($data['tasa_mora_mensual']) : null)
        : $old['tasa_mora_mensual'];
    $linea = in_array($data['linea_credito'] ?? $old['linea_credito'] ?? 'comercial', ['comercial', 'consumo', 'puente', 'cartera_adquirida'], true)
        ? ($data['linea_credito'] ?? $old['linea_credito'] ?? 'comercial') : 'comercial';
    $garantiaTipo = in_array($data['garantia_tipo'] ?? $old['garantia_tipo'] ?? 'ninguna', ['ninguna', 'pagare', 'codeudor', 'prenda', 'hipoteca', 'otro'], true)
        ? ($data['garantia_tipo'] ?? $old['garantia_tipo'] ?? 'ninguna') : 'ninguna';
    $estado = in_array($data['estado'] ?? $old['estado'], ['activo', 'pagado', 'vencido', 'refinanciado', 'castigado'], true)
        ? ($data['estado'] ?? $old['estado']) : 'activo';

    $stmt = $pdo->prepare("
        UPDATE prestamos
        SET cliente_id = ?, prestatario = ?, monto_original = ?, tasa_mensual = ?, tasa_mora_mensual = ?,
            comision = ?, num_cuotas = ?, modalidad = ?, periodicidad = ?, linea_credito = ?,
            dias_gracia = ?, garantia_tipo = ?, garantia_detalle = ?, fecha_inicio = ?, notas = ?, estado = ?
        WHERE id = ? AND user_id = ?
    ");
    $stmt->execute([
        $clienteId,
        $prestatarioNombre,
        $monto,
        $tasa,
        $tasaMora,
        $comision,
        $cuotas,
        $modalidad,
        $periodicidad,
        $linea,
        isset($data['dias_gracia']) ? max(0, intval($data['dias_gracia'])) : intval($old['dias_gracia'] ?? 5),
        $garantiaTipo,
        array_key_exists('garantia_detalle', $data) ? $data['garantia_detalle'] : ($old['garantia_detalle'] ?? null),
        $data['fecha_inicio'],
        $data['notas'] ?? null,
        $estado,
        $id,
        $userId,
    ]);

    $pagosMap = cargarPagosPorPrestamos($pdo, $userId, [$id]);
    $stmtQ = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmtQ->execute([$id, $userId]);
    $prestamo = $stmtQ->fetch(PDO::FETCH_ASSOC);
    $enr = pvEnriquecerPrestamo($prestamo, $pagosMap[$id] ?? [], date('Y-m-d'));
    $enr['num_pagos'] = count(array_filter($pagosMap[$id] ?? [], fn($pg) => ($pg['tipo_pago'] ?? 'cuota') !== 'cesion_previa'));
    echo json_encode($enr);
}

// ===================== PAGOS Y PRELACIÓN =====================

function addPago(array $data): void {
    global $pdo;
    if (empty($data['prestamo_id']) || empty($data['monto'])) {
        http_response_code(400);
        echo json_encode(['error' => 'prestamo_id y monto son requeridos']);
        return;
    }

    $userId = $_SESSION['user_id'];
    $prestamoId = intval($data['prestamo_id']);
    $monto = round(floatval($data['monto']), 2);
    $fecha = !empty($data['fecha']) ? $data['fecha'] : date('Y-m-d');
    $tipoPagoSolicitado = $data['tipo_pago'] ?? 'cuota';
    $tipoPago = in_array($tipoPagoSolicitado, ['cuota', 'abono_capital', 'liquidacion'], true)
        ? $tipoPagoSolicitado : 'cuota';
    $estrategiaSolicitada = in_array($data['estrategia_abono'] ?? 'reducir_plazo', ['reducir_plazo', 'reducir_cuota'], true)
    ? ($data['estrategia_abono'] ?? 'reducir_plazo') : 'reducir_plazo';

    if ($monto <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'El monto del pago debe ser mayor a 0']);
        return;
    }

    try {
        $pdo->beginTransaction();

        $prestamoStmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
        $prestamoStmt->execute([$prestamoId, $userId]);
        $prestamo = $prestamoStmt->fetch(PDO::FETCH_ASSOC);
        if (!$prestamo) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(['error' => 'Préstamo no encontrado']);
            return;
        }
        if (in_array($prestamo['estado'], ['refinanciado', 'castigado'], true)) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(['error' => 'No se pueden registrar pagos en un préstamo ' . $prestamo['estado']]);
            return;
        }

        $pagosPrevios = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
        $cfg = obtenerCuentaConfig($pdo, $userId);
        $usuraEA = floatval($cfg['tasa_usura_ea'] ?? PV_USURA_EA_DEFAULT);
        $estadoPrevio = pvCalcularEstadoPrestamo($prestamo, $pagosPrevios, $fecha, $usuraEA);

        if ($tipoPago !== 'liquidacion' && $monto + 0.01 >= floatval($estadoPrevio['monto_liquidacion_con_mora']) && floatval($estadoPrevio['saldo_capital']) > 0) {
            $tipoPago = 'liquidacion';
        }

        $desglose = pvCalcularDesglosePago($prestamo, $estadoPrevio, $monto, $tipoPago);
        if ($tipoPago !== 'liquidacion' && $tipoPago !== 'abono_capital') {
            $tieneCuota = $desglose['monto_cuota_aplicado'] > 0.01;
            $tieneAbonoExtra = $desglose['monto_abono_extra'] > 0.01;
            $tipoPago = $tieneCuota && $tieneAbonoExtra
                ? 'mixto'
                : ($tieneAbonoExtra ? 'abono_capital' : 'cuota');
        }
        $estrategiaAbono = $desglose['monto_abono_extra'] > 0.01
            ? $estrategiaSolicitada
            : 'ninguna';

        $movCapId = null;
        $movIntId = null;
        if (!empty($data['registrar_en_cuenta'])) {
            if ($desglose['monto_capital'] > 0) {
                $stmtCap = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, tipo, monto, fecha, inversion_ref, notas) VALUES (?, 'deposito', ?, ?, ?, ?)");
                $stmtCap->execute([$userId, $desglose['monto_capital'], $fecha, $prestamo['prestatario'], 'Recuperación capital préstamo #' . $prestamoId]);
                $movCapId = intval($pdo->lastInsertId());
            }
            $gananciaPago = round($desglose['monto_interes'] + $desglose['monto_mora'] + $desglose['monto_comision'], 2);
            if ($gananciaPago > 0) {
                $notaInt = $desglose['monto_mora'] > 0
                    ? "Interés + mora préstamo #{$prestamoId}"
                    : "Interés cobrado préstamo #{$prestamoId}";
                $stmtInt = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, tipo, monto, fecha, inversion_ref, notas) VALUES (?, 'interes_prestamo', ?, ?, ?, ?)");
                $stmtInt->execute([$userId, $gananciaPago, $fecha, $prestamo['prestatario'], $notaInt]);
                $movIntId = intval($pdo->lastInsertId());
            }
        }

        $stmt = $pdo->prepare("INSERT INTO prestamo_pagos (
            user_id, prestamo_id, monto, tipo_pago, estrategia_abono,
            monto_capital, monto_abono_extra, monto_cuota_aplicado, monto_interes, monto_mora, monto_comision,
            mov_capital_id, mov_interes_id, fecha, notas
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
        $stmt->execute([
            $userId,
            $prestamoId,
            $monto,
            $tipoPago,
            $estrategiaAbono,
            $desglose['monto_capital'],
            $desglose['monto_abono_extra'],
            $desglose['monto_cuota_aplicado'],
            $desglose['monto_interes'],
            $desglose['monto_mora'],
            $desglose['monto_comision'],
            $movCapId,
            $movIntId,
            $fecha,
            $data['notas'] ?? null,
        ]);
        $pagoId = intval($pdo->lastInsertId());

        // Evaluar si el préstamo quedó saldado
        $pagosActualizados = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
        $estadoNuevo = pvCalcularEstadoPrestamo($prestamo, $pagosActualizados, $fecha);

        $umbralLiquidacion = round($estadoPrevio['total_pagado'] + $estadoPrevio['monto_liquidacion_con_mora'], 2);
        $totalNuevo = $estadoNuevo['total_pagado'];
        $estaPagado = ($estadoNuevo['saldo_capital'] <= 0.01)
            || ($totalNuevo + 0.01 >= $umbralLiquidacion)
            || ($estadoPrevio['total_programado'] !== null && $totalNuevo + 0.01 >= floatval($estadoPrevio['total_programado']));
        $nuevoEstado = $estaPagado ? 'pagado' : 'activo';

        $pdo->prepare("UPDATE prestamos SET estado = ? WHERE id = ? AND user_id = ?")->execute([$nuevoEstado, $prestamoId, $userId]);
        $pdo->commit();

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'pago_id' => $pagoId,
            'estado' => $nuevoEstado,
            'tipo_pago' => $tipoPago,
            'desglose' => $desglose,
            'saldo_capital_restante' => $estadoNuevo['saldo_capital'],
            'monto_liquidacion' => $estadoNuevo['monto_liquidacion'],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error al registrar pago: ' . $e->getMessage()]);
    }
}

function deletePago(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    if (empty($data['id'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        return;
    }

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT * FROM prestamo_pagos WHERE id = ? AND user_id = ?");
        $stmt->execute([intval($data['id']), $userId]);
        $pago = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$pago) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(['error' => 'Pago no encontrado']);
            return;
        }

        $prestamoId = intval($pago['prestamo_id']);
        if (!empty($pago['mov_capital_id'])) {
            $pdo->prepare("DELETE FROM cuenta_movimientos WHERE id = ? AND user_id = ?")->execute([intval($pago['mov_capital_id']), $userId]);
        }
        if (!empty($pago['mov_interes_id'])) {
            $pdo->prepare("DELETE FROM cuenta_movimientos WHERE id = ? AND user_id = ?")->execute([intval($pago['mov_interes_id']), $userId]);
        }

        $pdo->prepare("DELETE FROM prestamo_pagos WHERE id = ? AND user_id = ?")->execute([intval($data['id']), $userId]);

        // Recalcular estado del préstamo
        $pStmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
        $pStmt->execute([$prestamoId, $userId]);
        $prestamo = $pStmt->fetch(PDO::FETCH_ASSOC);
        if ($prestamo && !in_array($prestamo['estado'], ['refinanciado', 'castigado'], true)) {
            $pagosRest = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
            $estadoNuevo = pvCalcularEstadoPrestamo($prestamo, $pagosRest, date('Y-m-d'));
            $nuevoEstado = $estadoNuevo['saldo_capital'] <= 0.01 ? 'pagado' : 'activo';
            $pdo->prepare("UPDATE prestamos SET estado = ? WHERE id = ? AND user_id = ?")->execute([$nuevoEstado, $prestamoId, $userId]);
        }

        $pdo->commit();
        echo json_encode(['success' => true]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error al eliminar pago: ' . $e->getMessage()]);
    }
}

function deletePrestamo(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    if (empty($data['id'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        return;
    }
    $id = intval($data['id']);

    try {
        $pdo->beginTransaction();

        $pStmt = $pdo->prepare("SELECT cuenta_movimiento_id FROM prestamos WHERE id = ? AND user_id = ?");
        $pStmt->execute([$id, $userId]);
        $movPrestamoId = $pStmt->fetchColumn();

        $pagosStmt = $pdo->prepare("SELECT mov_capital_id, mov_interes_id FROM prestamo_pagos WHERE prestamo_id = ? AND user_id = ?");
        $pagosStmt->execute([$id, $userId]);
        $movIds = [];
        if ($movPrestamoId) $movIds[] = intval($movPrestamoId);
        foreach ($pagosStmt->fetchAll(PDO::FETCH_ASSOC) as $pg) {
            if (!empty($pg['mov_capital_id'])) $movIds[] = intval($pg['mov_capital_id']);
            if (!empty($pg['mov_interes_id'])) $movIds[] = intval($pg['mov_interes_id']);
        }
        if (!empty($movIds)) {
            $placeholders = implode(',', array_fill(0, count($movIds), '?'));
            $pdo->prepare("DELETE FROM cuenta_movimientos WHERE user_id = ? AND id IN ($placeholders)")->execute(array_merge([$userId], $movIds));
        }

        $pdo->prepare("DELETE FROM cuotas_prestamo WHERE prestamo_id = ?")->execute([$id]);
        $pdo->prepare("DELETE FROM prestamo_pagos WHERE prestamo_id = ? AND user_id = ?")->execute([$id, $userId]);
        $pdo->prepare("DELETE FROM prestamos WHERE id = ? AND user_id = ?")->execute([$id, $userId]);

        $pdo->commit();
        echo json_encode(['success' => true]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error al eliminar préstamo: ' . $e->getMessage()]);
    }
}

// ===================== COMPRA / CESIÓN DE CARTERA =====================

function construirEstadoCesion(array $data): array {
    $montoOriginal = floatval($data['monto_original'] ?? 0);
    $tasaMensual = floatval($data['tasa_mensual'] ?? 0);
    $numCuotas = max(1, intval($data['num_cuotas'] ?? 1));
    $comision = floatval($data['comision'] ?? 0);
    $fechaInicio = $data['fecha_inicio'] ?? date('Y-m-d');
    $fechaCesion = $data['fecha_cesion'] ?? date('Y-m-d');
    $modalidad = in_array($data['modalidad'] ?? 'amortizacion', ['amortizacion', 'solo_interes', 'pago_unico'], true)
        ? $data['modalidad'] : 'amortizacion';
    $periodicidad = in_array($data['periodicidad'] ?? 'mensual', ['mensual', 'quincenal', 'semanal'], true)
        ? $data['periodicidad'] : 'mensual';
    $pagosPreviosTotal = max(0.0, floatval($data['pagos_previos'] ?? 0));

    $prestamoSimulado = [
        'monto_original' => $montoOriginal,
        'tasa_mensual' => $tasaMensual,
        'comision' => $comision,
        'comision_tipo' => 'diferida',
        'num_cuotas' => $numCuotas,
        'modalidad' => $modalidad,
        'periodicidad' => $periodicidad,
        'fecha_inicio' => $fechaInicio,
        'dias_gracia' => isset($data['dias_gracia']) ? intval($data['dias_gracia']) : PV_DIAS_GRACIA_DEFAULT,
        'dias_sin_interes' => isset($data['dias_sin_interes']) ? intval($data['dias_sin_interes']) : PV_DIAS_SIN_INTERES_DEFAULT,
        'tasa_mora_mensual' => $data['tasa_mora_mensual'] ?? null,
        'estado' => 'activo',
    ];

    $pagosArray = $pagosPreviosTotal > 0 ? [['monto' => $pagosPreviosTotal, 'fecha' => $fechaCesion]] : [];
    $estadoAlCorte = pvCalcularEstadoPrestamo($prestamoSimulado, $pagosArray, $fechaCesion);

    $capitalCedido = $estadoAlCorte['saldo_capital'];
    $interesCausado = $estadoAlCorte['interes_liquidacion'];
    $precioSugerido = round($capitalCedido + $interesCausado, 2);
    $valorCompra = isset($data['valor_compra_cartera']) && $data['valor_compra_cartera'] !== ''
        ? floatval($data['valor_compra_cartera'])
        : $precioSugerido;

    $flujoFuturoTotal = $estadoAlCorte['total_programado'] !== null
        ? max(0.0, floatval($estadoAlCorte['total_programado']) - $pagosPreviosTotal)
        : ($capitalCedido + $estadoAlCorte['cuota']);
    $utilidadEstimadaHolding = round($flujoFuturoTotal - $valorCompra, 2);
    $roiEstimadoPct = $valorCompra > 0 ? round(($utilidadEstimadaHolding / $valorCompra) * 100.0, 2) : 0.0;

    return [
        'prestamo_simulado' => $prestamoSimulado,
        'estado_al_corte' => $estadoAlCorte,
        'capital_cedido' => $capitalCedido,
        'interes_causado_cesion' => $interesCausado,
        'precio_sugerido_cesion' => $precioSugerido,
        'valor_compra_cartera' => round($valorCompra, 2),
        'flujo_futuro_por_cobrar' => round($flujoFuturoTotal, 2),
        'utilidad_estimada_holding' => $utilidadEstimadaHolding,
        'roi_estimado_holding_pct' => $roiEstimadoPct,
        'pagos_previos_total' => round($pagosPreviosTotal, 2),
    ];
}

function previewCesion(array $data): void {
    if (floatval($data['monto_original'] ?? 0) <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'monto_original debe ser mayor a 0']);
        return;
    }
    $res = construirEstadoCesion($data);
    echo json_encode([
        'success' => true,
        'capital_cedido' => $res['capital_cedido'],
        'interes_causado_cesion' => $res['interes_causado_cesion'],
        'precio_sugerido_cesion' => $res['precio_sugerido_cesion'],
        'valor_compra_cartera' => $res['valor_compra_cartera'],
        'flujo_futuro_por_cobrar' => $res['flujo_futuro_por_cobrar'],
        'utilidad_estimada_holding' => $res['utilidad_estimada_holding'],
        'roi_estimado_holding_pct' => $res['roi_estimado_holding_pct'],
        'cuota' => $res['estado_al_corte']['cuota'],
        'proxima_cuota' => $res['estado_al_corte']['proxima_cuota'],
        'en_mora' => $res['estado_al_corte']['en_mora'],
        'dias_atraso' => $res['estado_al_corte']['dias_atraso'],
    ]);
}

function comprarCartera(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    if (floatval($data['monto_original'] ?? 0) <= 0 || empty($data['fecha_inicio'])) {
        http_response_code(400);
        echo json_encode(['error' => 'monto_original y fecha_inicio son obligatorios']);
        return;
    }
    $clienteIdInput = !empty($data['cliente_id']) ? intval($data['cliente_id']) : null;
    $prestatarioInput = trim($data['prestatario'] ?? '');
    if (!$clienteIdInput && $prestatarioInput === '') {
        http_response_code(400);
        echo json_encode(['error' => 'Prestatario o cliente_id requerido']);
        return;
    }

    $cesion = construirEstadoCesion($data);
    if ($cesion['capital_cedido'] <= 0.01) {
        http_response_code(400);
        echo json_encode(['error' => 'El capital pendiente cedido debe ser mayor a 0']);
        return;
    }

    $cedente = trim($data['cedente'] ?? 'Daniel Personal');
    $fechaCesion = $data['fecha_cesion'] ?? date('Y-m-d');
    $valorCompra = $cesion['valor_compra_cartera'];
    if ($valorCompra <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'El valor de compra de cartera debe ser mayor a 0']);
        return;
    }

    $registrarEnCuenta = !isset($data['registrar_en_cuenta']) || !empty($data['registrar_en_cuenta']);
    $garantiaTipo = in_array($data['garantia_tipo'] ?? 'ninguna', ['ninguna', 'pagare', 'codeudor', 'prenda', 'hipoteca', 'otro'], true)
        ? $data['garantia_tipo'] : 'ninguna';

    try {
        $pdo->beginTransaction();

        [$clienteId, $prestatarioNombre] = resolverOCrearClienteId($pdo, $userId, $clienteIdInput, $prestatarioInput);

        $movId = null;
        if ($registrarEnCuenta) {
            $stmtMov = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, tipo, monto, fecha, inversion_ref, notas) VALUES (?, 'retiro', ?, ?, ?, ?)");
            $stmtMov->execute([
                $userId,
                $valorCompra,
                $fechaCesion,
                $prestatarioNombre,
                "Compra de cartera a {$cedente} (Cap. cedido: $" . number_format($cesion['capital_cedido'], 0, ',', '.') . ")",
            ]);
            $movId = intval($pdo->lastInsertId());
        }

        $sim = $cesion['prestamo_simulado'];
        $notas = trim(($data['notas'] ?? '') . "\n[CESIÓN] Adquirido a {$cedente} el {$fechaCesion} por $" . number_format($valorCompra, 2, ',', '.'));

        $stmt = $pdo->prepare("INSERT INTO prestamos (
            user_id, cliente_id, prestatario, monto_original, tasa_mensual, tasa_mora_mensual,
            comision, comision_tipo, num_cuotas, modalidad, periodicidad, linea_credito,
            tipo_origen, cedente, fecha_cesion, valor_compra_cartera, capital_cedido, interes_cesion,
            dias_gracia, dias_sin_interes, garantia_tipo, garantia_detalle,
            cuenta_movimiento_id, fecha_inicio, notas
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'cartera_adquirida', 'compra_cartera', ?,?,?,?,?,?,?,?,?,?,?,?)");

        $stmt->execute([
            $userId,
            $clienteId,
            $prestatarioNombre,
            $sim['monto_original'],
            $sim['tasa_mensual'],
            $sim['tasa_mora_mensual'],
            $sim['comision'],
            'diferida',
            $sim['num_cuotas'],
            $sim['modalidad'],
            $sim['periodicidad'],
            $cedente,
            $fechaCesion,
            $valorCompra,
            $cesion['capital_cedido'],
            $cesion['interes_causado_cesion'],
            $sim['dias_gracia'],
            $sim['dias_sin_interes'],
            $garantiaTipo,
            !empty($data['garantia_detalle']) ? trim($data['garantia_detalle']) : null,
            $movId,
            $sim['fecha_inicio'],
            $notas,
        ]);

        $prestamoId = intval($pdo->lastInsertId());

        // Registrar historial previo a la cesión para mantener intacta la tabla del deudor sin afectar la caja de Boxwill
        if ($cesion['pagos_previos_total'] > 0) {
            $stAlCorte = $cesion['estado_al_corte'];
            $pdo->prepare("INSERT INTO prestamo_pagos (
                user_id, prestamo_id, monto, tipo_pago, estrategia_abono,
                monto_capital, monto_interes, monto_mora, monto_comision, fecha, notas
            ) VALUES (?, ?, ?, 'cesion_previa', 'ninguna', ?, ?, 0, 0, ?, ?)")->execute([
                $userId,
                $prestamoId,
                $cesion['pagos_previos_total'],
                $stAlCorte['capital_pagado'],
                $stAlCorte['interes_pagado'],
                $fechaCesion,
                "Pagos previos realizados antes de cesión desde {$cedente}",
            ]);
        }

        $pdo->commit();

        $q = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
        $q->execute([$prestamoId, $userId]);
        $creado = $q->fetch(PDO::FETCH_ASSOC);
        $pagos = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
        http_response_code(201);
        echo json_encode(pvEnriquecerPrestamo($creado, $pagos, date('Y-m-d')));
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error al comprar cartera: ' . $e->getMessage()]);
    }
}

// ===================== SIMULADOR PERSONAL VS HOLDING =====================

function simularDecision(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $cfg = obtenerCuentaConfig($pdo, $userId);

    $params = [
        'monto' => floatval($data['monto'] ?? 0),
        'tasa_mensual' => floatval($data['tasa_mensual'] ?? 0),
        'num_cuotas' => intval($data['num_cuotas'] ?? 1),
        'comision' => floatval($data['comision'] ?? 0),
        'modalidad' => $data['modalidad'] ?? 'amortizacion',
        'periodicidad' => $data['periodicidad'] ?? 'mensual',
        'tasa_banco_ea' => isset($data['tasa_banco_ea']) ? floatval($data['tasa_banco_ea']) : floatval($cfg['tasa_rendimiento'] ?? 8.0),
        'porcentaje_nomina' => isset($data['porcentaje_nomina']) ? floatval($data['porcentaje_nomina']) : floatval($cfg['porcentaje_salario'] ?? 0.0),
        'participacion_utilidades' => isset($data['participacion_utilidades']) ? floatval($data['participacion_utilidades']) : floatval($cfg['participacion_usuario'] ?? 50.0),
    ];

    if ($params['monto'] <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'El monto debe ser mayor a 0']);
        return;
    }

    $sim = pvSimularDecisionPersonalVsHolding($params);
    $usuraEA = floatval($cfg['tasa_usura_ea'] ?? 29.50);
    $sim['alerta_usura'] = $sim['tasa_ea'] > $usuraEA;
    $sim['tasa_usura_ea'] = $usuraEA;
    echo json_encode($sim);
}

// ===================== CASTIGO DE CARTERA =====================

function castigarPrestamo(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $id = intval($data['prestamo_id'] ?? $data['id'] ?? 0);
    if (!$id) {
        http_response_code(400);
        echo json_encode(['error' => 'prestamo_id requerido']);
        return;
    }

    $fechaCastigo = !empty($data['fecha_castigo']) ? $data['fecha_castigo'] : date('Y-m-d');
    $motivo = trim($data['motivo'] ?? 'Cartera declarada incobrable');

    $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$prestamo) {
        http_response_code(404);
        echo json_encode(['error' => 'Préstamo no encontrado']);
        return;
    }
    if (in_array($prestamo['estado'], ['pagado', 'refinanciado', 'castigado'], true)) {
        http_response_code(400);
        echo json_encode(['error' => 'No se puede castigar un préstamo en estado ' . $prestamo['estado']]);
        return;
    }

    $pdo->prepare("UPDATE prestamos SET estado = 'castigado', fecha_castigo = ?, motivo_castigo = ? WHERE id = ? AND user_id = ?")
        ->execute([$fechaCastigo, $motivo, $id, $userId]);

    $stmtQ = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ?");
    $stmtQ->execute([$id, $userId]);
    $actualizado = $stmtQ->fetch(PDO::FETCH_ASSOC);
    $pagos = cargarPagosPorPrestamos($pdo, $userId, [$id])[$id] ?? [];
    echo json_encode(pvEnriquecerPrestamo($actualizado, $pagos, date('Y-m-d')));
}

// ===================== REFINANCIACIÓN =====================

function calcularRefinanciacion(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    if (empty($data['prestamo_id']) || empty($data['fecha_refinanciacion'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID y fecha de refinanciación son obligatorios']);
        return;
    }

    $prestamoId = intval($data['prestamo_id']);
    $fechaRefinanciacion = $data['fecha_refinanciacion'];
    $nuevaTasa = isset($data['nueva_tasa']) && $data['nueva_tasa'] !== '' ? floatval($data['nueva_tasa']) : null;
    $nuevoPlazo = isset($data['nuevo_plazo']) && $data['nuevo_plazo'] !== '' ? intval($data['nuevo_plazo']) : null;
    $perdonIntereses = isset($data['perdon_intereses']) ? max(0.0, floatval($data['perdon_intereses'])) : 0.0;

    try {
        $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ? AND estado IN ('activo', 'vencido')");
        $stmt->execute([$prestamoId, $userId]);
        $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$prestamo) {
            http_response_code(404);
            echo json_encode(['error' => 'Préstamo no encontrado o ya liquidado']);
            return;
        }

        $pagos = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
        $estadoActual = pvCalcularEstadoPrestamo($prestamo, $pagos, $fechaRefinanciacion);
        $saldoPendiente = $estadoActual['saldo_capital'];

        $fechaCreacion = new DateTime($prestamo['fecha_inicio']);
        $fechaRefi = new DateTime($fechaRefinanciacion);
        $diff = $fechaCreacion->diff($fechaRefi);
        $mesesAtraso = max(1, $diff->m + ($diff->y * 12));

        // Interés devengado real a la fecha (liquidación + mora); si no tiene pagos previos, puede usar interés compuesto si es mayor o usar el devengado exacto
        $interesDevengado = round($estadoActual['interes_liquidacion'] + $estadoActual['interes_mora'], 2);
        $tasaOriginal = floatval($prestamo['tasa_mensual']);
        if (empty($pagos) && $tasaOriginal > 0) {
            $interesCompuesto = round($saldoPendiente * (pow(1 + ($tasaOriginal / 100.0), $mesesAtraso) - 1), 2);
            $interesBruto = max($interesDevengado, $interesCompuesto);
        } else {
            $interesBruto = $interesDevengado;
        }

        $perdonAplicado = min($perdonIntereses, $interesBruto);
        $interesCapitalizado = round(max(0.0, $interesBruto - $perdonAplicado), 2);
        $nuevoSaldo = round($saldoPendiente + $interesCapitalizado, 2);

        $tasaFinal = $nuevaTasa ?? $tasaOriginal;
        $plazoFinal = max(1, $nuevoPlazo ?? intval($prestamo['num_cuotas']));
        $periodicidad = $prestamo['periodicidad'] ?? 'mensual';

        $nuevaTabla = pvConstruirTabla($nuevoSaldo, $tasaFinal, $plazoFinal, $fechaRefinanciacion, 0.0, 'amortizacion', $periodicidad, 'diferida');
        $cuotaMensual = round($nuevaTabla['cuota'], 2);
        $tablaFull = $nuevaTabla['tabla'];

        $tablaPreview = [];
        $limit = min(5, count($tablaFull));
        for ($i = 0; $i < $limit; $i++) {
            $row = $tablaFull[$i];
            $tablaPreview[] = [
                'cuota' => $row['cuota_num'],
                'fecha' => $row['fecha_vencimiento'],
                'cuota_total' => $row['cuota_total'],
                'capital' => $row['capital'],
                'interes' => $row['interes'],
                'saldo' => $row['saldo_restante'],
            ];
        }
        if (count($tablaFull) > 5) {
            $tablaPreview[] = ['...' => '...'];
            $last = end($tablaFull);
            $tablaPreview[] = [
                'cuota' => $last['cuota_num'],
                'fecha' => $last['fecha_vencimiento'],
                'cuota_total' => $last['cuota_total'],
                'capital' => $last['capital'],
                'interes' => $last['interes'],
                'saldo' => $last['saldo_restante'],
            ];
        }

        echo json_encode([
            'success' => true,
            'prestamo_id' => $prestamoId,
            'deudor' => $prestamo['prestatario'],
            'fecha_refinanciacion' => $fechaRefinanciacion,
            'saldo_original_capital' => $saldoPendiente,
            'interes_acumulado_bruto' => $interesBruto,
            'perdon_intereses' => $perdonAplicado,
            'interes_capitalizado' => $interesCapitalizado,
            'nuevo_saldo' => $nuevoSaldo,
            'tasa_original' => $tasaOriginal,
            'tasa_nueva' => $tasaFinal,
            'plazo_original' => intval($prestamo['num_cuotas']),
            'plazo_nuevo' => $plazoFinal,
            'meses_atraso' => $mesesAtraso,
            'cuota_mensual' => $cuotaMensual,
            'total_a_pagar' => round($cuotaMensual * $plazoFinal, 2),
            'intereses_totales' => round(($cuotaMensual * $plazoFinal) - $nuevoSaldo, 2),
            'fecha_primer_pago' => pvAddPeriodo($fechaRefinanciacion, 1, $periodicidad),
            'tabla_preview' => $tablaPreview,
            'estado_actual' => $estadoActual,
        ]);
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(['error' => 'Error al calcular refinanciación: ' . $e->getMessage()]);
    }
}

function ejecutarRefinanciacion(array $data): void {
    global $pdo;
    $userId = $_SESSION['user_id'];

    if (empty($data['prestamo_id']) || empty($data['fecha_refinanciacion']) || empty($data['nuevo_plazo'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID, fecha de refinanciación y nuevo plazo son obligatorios']);
        return;
    }

    $prestamoId = intval($data['prestamo_id']);
    $fechaRefinanciacion = $data['fecha_refinanciacion'];
    $nuevoPlazo = max(1, intval($data['nuevo_plazo']));
    $nuevaTasa = isset($data['nueva_tasa']) && $data['nueva_tasa'] !== '' ? floatval($data['nueva_tasa']) : null;
    $perdonIntereses = isset($data['perdon_intereses']) ? max(0.0, floatval($data['perdon_intereses'])) : 0.0;
    $notasAdicionales = isset($data['notas']) ? trim($data['notas']) : '';

    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("SELECT * FROM prestamos WHERE id = ? AND user_id = ? AND estado IN ('activo', 'vencido')");
        $stmt->execute([$prestamoId, $userId]);
        $prestamo = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$prestamo) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(['error' => 'Préstamo no encontrado o ya liquidado']);
            return;
        }
        if (!empty($prestamo['refinanciado']) && $prestamo['estado'] === 'refinanciado') {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(['error' => 'Este préstamo ya fue refinanciado']);
            return;
        }

        $pagos = cargarPagosPorPrestamos($pdo, $userId, [$prestamoId])[$prestamoId] ?? [];
        $estadoActual = pvCalcularEstadoPrestamo($prestamo, $pagos, $fechaRefinanciacion);
        $saldoPendiente = $estadoActual['saldo_capital'];

        $fechaCreacion = new DateTime($prestamo['fecha_inicio']);
        $fechaRefi = new DateTime($fechaRefinanciacion);
        $diff = $fechaCreacion->diff($fechaRefi);
        $mesesAtraso = max(1, $diff->m + ($diff->y * 12));

        $tasaOriginal = floatval($prestamo['tasa_mensual']);
        $interesDevengado = round($estadoActual['interes_liquidacion'] + $estadoActual['interes_mora'], 2);
        if (empty($pagos) && $tasaOriginal > 0) {
            $interesCompuesto = round($saldoPendiente * (pow(1 + ($tasaOriginal / 100.0), $mesesAtraso) - 1), 2);
            $interesBruto = max($interesDevengado, $interesCompuesto);
        } else {
            $interesBruto = $interesDevengado;
        }

        $perdonAplicado = min($perdonIntereses, $interesBruto);
        $interesCapitalizado = round(max(0.0, $interesBruto - $perdonAplicado), 2);
        $nuevoSaldo = round($saldoPendiente + $interesCapitalizado, 2);
        $tasaFinal = $nuevaTasa ?? $tasaOriginal;
        $periodicidad = $prestamo['periodicidad'] ?? 'mensual';

        $nuevaTabla = pvConstruirTabla($nuevoSaldo, $tasaFinal, $nuevoPlazo, $fechaRefinanciacion, 0.0, 'amortizacion', $periodicidad, 'diferida');
        $cuotaMensual = round($nuevaTabla['cuota'], 2);

        $pdo->prepare("UPDATE prestamos SET
            refinanciado = 1,
            estado = 'refinanciado',
            fecha_refinanciacion = ?,
            intereses_capitalizados = ?,
            saldo_original = ?,
            tasa_refinanciada = ?,
            plazo_original = ?,
            perdon_intereses = ?
        WHERE id = ? AND user_id = ?")->execute([
            $fechaRefinanciacion,
            $interesCapitalizado,
            $saldoPendiente,
            $tasaFinal,
            intval($prestamo['num_cuotas']),
            $perdonAplicado,
            $prestamoId,
            $userId,
        ]);

        $notas = "REFINANCIACIÓN del préstamo #{$prestamoId}\n" .
            "Deudor: {$prestamo['prestatario']}\n" .
            "Capital pendiente original: $" . number_format($saldoPendiente, 2) . "\n" .
            "Interés acumulado bruto: $" . number_format($interesBruto, 2) . "\n" .
            "Perdón de intereses: $" . number_format($perdonAplicado, 2) . "\n" .
            "Interés capitalizado: $" . number_format($interesCapitalizado, 2) . "\n" .
            "Nuevo saldo: $" . number_format($nuevoSaldo, 2) . "\n" .
            "Tasa original: {$tasaOriginal}% -> Nueva tasa: {$tasaFinal}%\n" .
            "Plazo original: {$prestamo['num_cuotas']} -> Nuevo plazo: {$nuevoPlazo}\n" .
            ($notasAdicionales ? "Notas adicionales: {$notasAdicionales}" : "");

        $nombreBase = preg_replace('/\s*\(REFI\)$/', '', $prestamo['prestatario']);
        $stmtIns = $pdo->prepare("INSERT INTO prestamos (
            user_id, cliente_id, prestatario, monto_original, tasa_mensual, tasa_mora_mensual,
            comision, comision_tipo, num_cuotas, modalidad, periodicidad, linea_credito,
            tipo_origen, dias_gracia, dias_sin_interes, garantia_tipo, garantia_detalle,
            fecha_inicio, estado, notas, prestamo_original_id, refinanciado,
            fecha_refinanciacion, intereses_capitalizados, saldo_original, tasa_refinanciada,
            plazo_original, perdon_intereses
        ) VALUES (?,?,?,?,?, ?,0,'diferida', ?, 'amortizacion', ?, ?, ?,?,?,?,?, ?, 'activo', ?, ?, 1, ?, ?, ?, ?, ?, ?)");

        $stmtIns->execute([
            $userId,
            $prestamo['cliente_id'],
            $nombreBase . ' (REFI)',
            $nuevoSaldo,
            $tasaFinal,
            $prestamo['tasa_mora_mensual'],
            $nuevoPlazo,
            $periodicidad,
            $prestamo['linea_credito'] ?? 'comercial',
            $prestamo['tipo_origen'] ?? 'originacion_propia',
            intval($prestamo['dias_gracia'] ?? PV_DIAS_GRACIA_DEFAULT),
            intval($prestamo['dias_sin_interes'] ?? PV_DIAS_SIN_INTERES_DEFAULT),
            $prestamo['garantia_tipo'] ?? 'ninguna',
            $prestamo['garantia_detalle'] ?? null,
            $fechaRefinanciacion,
            $notas,
            $prestamoId,
            $fechaRefinanciacion,
            $interesCapitalizado,
            $saldoPendiente,
            $tasaFinal,
            intval($prestamo['num_cuotas']),
            $perdonAplicado,
        ]);

        $nuevoPrestamoId = intval($pdo->lastInsertId());

        $stmtCuota = $pdo->prepare("INSERT INTO cuotas_prestamo (
            prestamo_id, numero_cuota, fecha_vencimiento, monto_total,
            capital, interes, saldo_restante, estado
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente')");

        foreach ($nuevaTabla['tabla'] as $row) {
            $stmtCuota->execute([
                $nuevoPrestamoId,
                $row['cuota_num'],
                $row['fecha_vencimiento'],
                $row['cuota_total'],
                $row['capital'],
                $row['interes'],
                $row['saldo_restante'],
            ]);
        }

        $pdo->commit();

        echo json_encode([
            'success' => true,
            'nuevo_prestamo_id' => $nuevoPrestamoId,
            'resumen' => [
                'saldo_original' => $saldoPendiente,
                'interes_acumulado' => $interesBruto,
                'perdon_intereses' => $perdonAplicado,
                'interes_capitalizado' => $interesCapitalizado,
                'nuevo_saldo' => $nuevoSaldo,
                'meses_atraso' => $mesesAtraso,
                'tasa_nueva' => $tasaFinal,
                'plazo_nuevo' => $nuevoPlazo,
                'cuota_mensual' => $cuotaMensual,
                'total_pagar' => round($cuotaMensual * $nuevoPlazo, 2),
                'interes_total' => round(($cuotaMensual * $nuevoPlazo) - $nuevoSaldo, 2),
                'fecha_primer_pago' => pvAddPeriodo($fechaRefinanciacion, 1, $periodicidad),
            ],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(500);
        echo json_encode(['error' => 'Error en refinanciación: ' . $e->getMessage()]);
    }
}
?>
