<?php
require_once 'config.php';
require_once __DIR__ . '/lib/accounts.php';
require_once __DIR__ . '/lib/currency.php';

session_start();
if (!isset($_SESSION['authenticated']) || $_SESSION['authenticated'] !== true) {
    http_response_code(401);
    echo json_encode(['error' => 'No autenticado']);
    exit();
}
// Permite que las consultas paralelas de esta sesión se ejecuten a la vez.
session_write_close();

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

// Ensure tables exist
ensureTables();

switch ($method) {
    case 'GET':
        if ($action === 'accounts') getAccounts();
        elseif ($action === 'rates') getRates();
        elseif ($action === 'config') getConfig();
        elseif ($action === 'metrics') getMetrics();
        else getMovimientos();
        break;
    case 'POST':
        $data = json_decode(file_get_contents('php://input'), true);
        if ($action === 'account') addAccount($data);
        elseif ($action === 'transfer') transferBetweenAccounts($data);
        elseif ($action === 'config') updateConfig($data);
        else addMovimiento($data);
        break;
    case 'PUT':
        $data = json_decode(file_get_contents('php://input'), true);
        if ($action === 'account') updateAccount($data);
        else updateMovimiento($data);
        break;
    case 'DELETE':
        if ($action === 'account') deleteAccount();
        else deleteMovimiento();
        break;
    default:
        http_response_code(405);
        echo json_encode(['error' => 'Método no permitido']);
}

function ensureTables() {
    global $pdo;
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

    try { $pdo->exec("ALTER TABLE cuenta_config ADD COLUMN porcentaje_salario DECIMAL(5,2) DEFAULT 0.00"); } catch (Exception $e) {}
    try { $pdo->exec("ALTER TABLE cuenta_config ADD COLUMN ibc_ea DECIMAL(6,2) DEFAULT 19.51"); } catch (Exception $e) {}
    try { $pdo->exec("ALTER TABLE cuenta_config ADD COLUMN tasa_usura_ea DECIMAL(6,2) DEFAULT 29.27"); } catch (Exception $e) {}
    try { $pdo->exec("ALTER TABLE cuenta_config ADD COLUMN participacion_usuario DECIMAL(5,2) DEFAULT 50.00"); } catch (Exception $e) {}

    $pdo->exec("CREATE TABLE IF NOT EXISTS cuenta_movimientos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        tipo ENUM('deposito', 'retiro', 'rendimiento', 'interes_prestamo', 'gasto', 'nomina', 'ingreso_esperado') NOT NULL,
        monto DECIMAL(12,2) NOT NULL,
        fecha DATE NOT NULL,
        inversion_ref VARCHAR(255) NULL,
        notas TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )");

    try { $pdo->exec("ALTER TABLE cuenta_movimientos MODIFY COLUMN tipo ENUM('deposito', 'retiro', 'rendimiento', 'interes_prestamo', 'gasto', 'nomina', 'ingreso_esperado') NOT NULL"); } catch (Exception $e) {}
    $stmtName = $pdo->prepare("SELECT nombre_banco FROM cuenta_config WHERE user_id = ?");
    $stmtName->execute([$_SESSION['user_id']]);
    $defaultName = $stmtName->fetchColumn() ?: 'Cuenta Alto Rendimiento';
    ensureBankAccountSchema($pdo, (int)$_SESSION['user_id'], $defaultName);
    ensureCurrencyTables($pdo);
}

function getAccounts() {
    global $pdo;
    $userId = $_SESSION['user_id'];
    try {
        ensureBankAccountSchema($pdo, $userId, 'Cuenta Alto Rendimiento');
        $stmt = $pdo->prepare("SELECT a.id, a.nombre, a.moneda, a.tipo,
            COALESCE(SUM(CASE WHEN m.tipo IN ('deposito','rendimiento','interes_prestamo') THEN m.monto
                WHEN m.tipo IN ('retiro','gasto','nomina') THEN -m.monto ELSE 0 END), 0) AS saldo
            FROM cuenta_cuentas a
            LEFT JOIN cuenta_movimientos m ON m.user_id = a.user_id
                AND (m.account_id = a.id OR (m.account_id IS NULL AND a.id = (SELECT MIN(a2.id) FROM cuenta_cuentas a2 WHERE a2.user_id = a.user_id)))
            WHERE a.user_id = ? GROUP BY a.id ORDER BY a.id");
        $stmt->execute([$userId]);
        $accounts = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($accounts as &$account) {
            try {
                $account['saldo_cop'] = round(convertCurrencyAmount($pdo, $account['saldo'], $account['moneda'], 'COP'), 2);
                $account['error_tipo_cambio'] = null;
            } catch (Exception $e) {
                $account['saldo_cop'] = null;
                $account['error_tipo_cambio'] = $e->getMessage();
            }
        }
        unset($account);
        echo json_encode($accounts);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['error' => $e->getMessage()]);
    }
}

function addAccount($data) {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $name = trim($data['nombre'] ?? '');
    $currency = strtoupper(trim($data['moneda'] ?? ''));
    $type = $data['tipo'] ?? 'banco';
    if ($name === '' || strlen($name) > 100 || !preg_match('/^[A-Z]{3}$/', $currency) || !in_array($type, ['banco', 'broker'], true)) {
        http_response_code(400);
        echo json_encode(['error' => 'Indica un nombre, tipo válido y código de moneda de 3 letras.']);
        return;
    }
    try {
        $stmt = $pdo->prepare("INSERT INTO cuenta_cuentas (user_id, nombre, moneda, tipo) VALUES (?, ?, ?, ?)");
        $stmt->execute([$userId, $name, $currency, $type]);
        http_response_code(201);
        echo json_encode(['id' => (int)$pdo->lastInsertId(), 'nombre' => $name, 'moneda' => $currency, 'tipo' => $type, 'saldo' => 0]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') {
            http_response_code(409);
            echo json_encode(['error' => 'Ya existe una cuenta con ese nombre.']);
            return;
        }
        throw $e;
    }
}

function updateAccount($data) {
    global $pdo;
    $id = (int)($data['id'] ?? 0);
    $name = trim($data['nombre'] ?? '');
    if ($id <= 0 || $name === '' || strlen($name) > 100) {
        http_response_code(400);
        echo json_encode(['error' => 'ID y nombre de cuenta válidos son obligatorios.']);
        return;
    }
    $stmt = $pdo->prepare("SELECT id FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $_SESSION['user_id']]);
    if (!$stmt->fetchColumn()) {
        http_response_code(404);
        echo json_encode(['error' => 'Cuenta no encontrada.']);
        return;
    }
    $stmt = $pdo->prepare("UPDATE cuenta_cuentas SET nombre = ? WHERE id = ? AND user_id = ?");
    $stmt->execute([$name, $id, $_SESSION['user_id']]);
    echo json_encode(['success' => true]);
}

function deleteAccount() {
    global $pdo;
    $data = json_decode(file_get_contents('php://input'), true);
    $id = (int)($data['id'] ?? 0);
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM cuenta_movimientos WHERE account_id = ? AND user_id = ?");
    $stmt->execute([$id, $_SESSION['user_id']]);
    if ($id <= 0 || (int)$stmt->fetchColumn() > 0) {
        http_response_code(400);
        echo json_encode(['error' => 'No se puede eliminar una cuenta con movimientos.']);
        return;
    }
    $stmt = $pdo->prepare("DELETE FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $_SESSION['user_id']]);
    echo json_encode(['success' => $stmt->rowCount() > 0]);
}

function transferBetweenAccounts($data) {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $sourceId = (int)($data['cuenta_origen_id'] ?? 0);
    $targetId = (int)($data['cuenta_destino_id'] ?? 0);
    $amount = round((float)($data['monto'] ?? 0), 2);
    $date = $data['fecha'] ?? date('Y-m-d');
    if ($sourceId <= 0 || $targetId <= 0 || $sourceId === $targetId || $amount <= 0 || !isValidDate($date)) {
        http_response_code(400);
        echo json_encode(['error' => 'Selecciona dos cuentas distintas y un monto mayor a cero.']);
        return;
    }
    try {
        $stmt = $pdo->prepare("SELECT id, nombre, moneda FROM cuenta_cuentas WHERE user_id = ? AND id IN (?, ?)");
        $stmt->execute([$userId, $sourceId, $targetId]);
        $accounts = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if (count($accounts) !== 2) throw new InvalidArgumentException('Una de las cuentas no existe.');
        $byId = [];
        foreach ($accounts as $account) $byId[(int)$account['id']] = $account;
        $source = $byId[$sourceId];
        $target = $byId[$targetId];

        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo IN ('deposito','rendimiento','interes_prestamo') THEN monto
            WHEN tipo IN ('retiro','gasto','nomina') THEN -monto ELSE 0 END), 0)
            FROM cuenta_movimientos WHERE user_id = ? AND account_id = ?");
        $stmt->execute([$userId, $sourceId]);
        if ((float)$stmt->fetchColumn() < $amount) throw new InvalidArgumentException('Saldo insuficiente en la cuenta de origen.');
        $targetAmount = round(convertCurrencyAmount($pdo, $amount, $source['moneda'], $target['moneda']), 2);
        $sourceCop = convertCurrencyAmount($pdo, $amount, $source['moneda'], 'COP');
        $targetCop = convertCurrencyAmount($pdo, $targetAmount, $target['moneda'], 'COP');
        $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, account_id, tipo, monto, monto_cop, fecha, inversion_ref, notas)
            VALUES (?, ?, 'retiro', ?, ?, ?, ?, ?), (?, ?, 'deposito', ?, ?, ?, ?, ?)");
        $note = "Transferencia entre cuentas; tasa aplicada " . number_format($targetAmount / $amount, 8, '.', '');
        $stmt->execute([$userId, $sourceId, $amount, $sourceCop, $date, $target['nombre'], $note, $userId, $targetId, $targetAmount, $targetCop, $date, $source['nombre'], $note]);
        $pdo->commit();
        echo json_encode(['success' => true, 'monto_origen' => $amount, 'monto_destino' => round($targetAmount, 2), 'moneda_destino' => $target['moneda']]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code($e instanceof InvalidArgumentException ? 400 : 502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}

function getRates() {
    global $pdo;
    try {
        $rates = [];
        foreach (['USD', 'EUR', 'GBP', 'CAD', 'MXN'] as $currency) {
            $rates[$currency] = getExchangeRate($pdo, $currency, 'COP');
        }
        echo json_encode(['base' => 'COP', 'rates' => $rates, 'updated_at' => date(DATE_ATOM)]);
    } catch (Exception $e) {
        http_response_code(502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}

function getConfig() {
    global $pdo;
    $userId = $_SESSION['user_id'];
    
    try {
        $stmt = $pdo->prepare("SELECT * FROM cuenta_config WHERE user_id = ?");
        $stmt->execute([$userId]);
        $config = $stmt->fetch(PDO::FETCH_ASSOC);
        
        if (!$config) {
            $pdo->prepare("INSERT INTO cuenta_config (user_id, nombre_banco, tasa_rendimiento) VALUES (?, 'Cuenta Alto Rendimiento', 8.00)")->execute([$userId]);
            $stmt->execute([$userId]);
            $config = $stmt->fetch(PDO::FETCH_ASSOC);
        }
        echo json_encode($config);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['error' => 'Error 500: ' . $e->getMessage()]);
    }
}

function updateConfig($data) {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $nombre = !empty($data['nombre_banco']) ? trim($data['nombre_banco']) : 'Cuenta Alto Rendimiento';
    $tasa = isset($data['tasa_rendimiento']) ? floatval($data['tasa_rendimiento']) : 8.00;
    $salario = isset($data['porcentaje_salario']) ? floatval($data['porcentaje_salario']) : null;
    $ibcEa = isset($data['ibc_ea']) ? floatval($data['ibc_ea']) : null;
    $tasaUsura = isset($data['tasa_usura_ea']) ? floatval($data['tasa_usura_ea']) : ($ibcEa !== null ? round($ibcEa * 1.5, 2) : null);
    $participacion = isset($data['participacion_usuario']) ? floatval($data['participacion_usuario']) : null;

    if ($tasa < 0 || $tasa > 100) {
        http_response_code(400);
        echo json_encode(['error' => 'Tasa debe ser entre 0 y 100']);
        return;
    }

    $fields = ['nombre_banco = ?', 'tasa_rendimiento = ?'];
    $params = [$nombre, $tasa];
    if ($salario !== null) { $fields[] = 'porcentaje_salario = ?'; $params[] = $salario; }
    if ($ibcEa !== null) { $fields[] = 'ibc_ea = ?'; $params[] = $ibcEa; }
    if ($tasaUsura !== null) { $fields[] = 'tasa_usura_ea = ?'; $params[] = $tasaUsura; }
    if ($participacion !== null) { $fields[] = 'participacion_usuario = ?'; $params[] = $participacion; }
    $params[] = $userId;

    $stmt = $pdo->prepare("UPDATE cuenta_config SET " . implode(', ', $fields) . " WHERE user_id = ?");
    $stmt->execute($params);
    if (!empty($data['account_id'])) {
        $accountName = trim($data['nombre_banco'] ?? '');
        if ($accountName !== '' && strlen($accountName) <= 100) {
            try {
                $stmt = $pdo->prepare("UPDATE cuenta_cuentas SET nombre = ? WHERE id = ? AND user_id = ?");
                $stmt->execute([$accountName, (int)$data['account_id'], $userId]);
            } catch (PDOException $e) {
                if ($e->getCode() === '23000') {
                    http_response_code(409);
                    echo json_encode(['error' => 'Ya existe una cuenta con ese nombre.']);
                    return;
                }
                throw $e;
            }
        }
    }
    getConfig();
}

function getMovimientos() {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $accountId = (int)($_GET['account_id'] ?? 0);
    if ($accountId > 0) {
        $stmt = $pdo->prepare("SELECT * FROM cuenta_movimientos WHERE user_id = ? AND
            (account_id = ? OR (account_id IS NULL AND ? = (SELECT MIN(id) FROM cuenta_cuentas WHERE user_id = ?)))
            ORDER BY fecha DESC, id DESC LIMIT 100");
        $stmt->execute([$userId, $accountId, $accountId, $userId]);
    } else {
        $stmt = $pdo->prepare("SELECT * FROM cuenta_movimientos WHERE user_id = ? ORDER BY fecha DESC, id DESC LIMIT 100");
        $stmt->execute([$userId]);
    }
    echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
}

function getMetrics() {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $accountId = (int)($_GET['account_id'] ?? 0);

    try {
        // Config (Robusto)
        $stmtCfg = $pdo->prepare("SELECT * FROM cuenta_config WHERE user_id = ?");
        $stmtCfg->execute([$userId]);
        $cfg = $stmtCfg->fetch(PDO::FETCH_ASSOC);
        if (!$cfg) {
            $pdo->prepare("INSERT INTO cuenta_config (user_id, nombre_banco, tasa_rendimiento) VALUES (?, 'Cuenta Alto Rendimiento', 8.00)")->execute([$userId]);
            $stmtCfg->execute([$userId]);
            $cfg = $stmtCfg->fetch(PDO::FETCH_ASSOC);
        }
        $tasa = floatval($cfg['tasa_rendimiento'] ?? 8.00);

        // Balance actual = depósitos + rendimientos + intereses de préstamos - (retiros + gastos + nómina)
        // ingreso_esperado NO afecta el saldo hasta que se convierta en deposito
        $account = null;
        if ($accountId > 0) {
            $stmtAccount = $pdo->prepare("SELECT nombre, moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
            $stmtAccount->execute([$accountId, $userId]);
            $account = $stmtAccount->fetch(PDO::FETCH_ASSOC);
            if (!$account) {
                http_response_code(404);
                echo json_encode(['error' => 'Cuenta no encontrada.']);
                return;
            }
            $amount = 'monto';
            $whereAccount = ' AND (account_id = ? OR (account_id IS NULL AND ? = (SELECT MIN(id) FROM cuenta_cuentas WHERE user_id = ?)))';
        } else {
            $amount = 'COALESCE(monto_cop, monto)';
            $whereAccount = '';
        }
        $stmt = $pdo->prepare("
            SELECT
                SUM(CASE WHEN tipo IN ('deposito','rendimiento','interes_prestamo') THEN $amount ELSE 0 END) -
                SUM(CASE WHEN tipo IN ('retiro','gasto','nomina') THEN $amount ELSE 0 END) as saldo,
                SUM(CASE WHEN tipo = 'deposito' THEN $amount ELSE 0 END) as total_depositos,
                SUM(CASE WHEN tipo = 'retiro' THEN $amount ELSE 0 END) as total_retiros,
                SUM(CASE WHEN tipo = 'rendimiento' THEN $amount ELSE 0 END) as total_rendimientos,
                SUM(CASE WHEN tipo = 'interes_prestamo' THEN $amount ELSE 0 END) as total_interes_prestamos,
                SUM(CASE WHEN tipo = 'gasto' THEN $amount ELSE 0 END) as total_gastos,
                SUM(CASE WHEN tipo = 'nomina' THEN $amount ELSE 0 END) as total_nomina,
                SUM(CASE WHEN tipo = 'ingreso_esperado' THEN $amount ELSE 0 END) as total_esperado
            FROM cuenta_movimientos
            WHERE user_id = ? $whereAccount
        ");
        $params = [$userId];
        if ($accountId > 0) {
            $params[] = $accountId;
            $params[] = $accountId;
            $params[] = $userId;
        }
        $stmt->execute($params);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        $saldo = floatval($row['saldo'] ?? 0);
        $totalDepositos = floatval($row['total_depositos'] ?? 0);
        $totalRetiros = floatval($row['total_retiros'] ?? 0);
        $totalRendimientos = floatval($row['total_rendimientos'] ?? 0);
        $totalInteresPrestamos = floatval($row['total_interes_prestamos'] ?? 0);
        $totalGastos = floatval($row['total_gastos'] ?? 0);
        $totalNomina = floatval($row['total_nomina'] ?? 0);
        $totalEsperado = floatval($row['total_esperado'] ?? 0);

        if ($accountId <= 0) {
            $stmtBalances = $pdo->prepare("SELECT a.moneda,
                SUM(CASE WHEN m.tipo IN ('deposito','rendimiento','interes_prestamo') THEN m.monto
                    WHEN m.tipo IN ('retiro','gasto','nomina') THEN -m.monto ELSE 0 END) AS saldo,
                SUM(CASE WHEN m.tipo = 'ingreso_esperado' THEN m.monto ELSE 0 END) AS total_esperado
                FROM cuenta_cuentas a
                LEFT JOIN cuenta_movimientos m ON m.user_id = a.user_id
                    AND (m.account_id = a.id OR (m.account_id IS NULL AND a.id = (SELECT MIN(a2.id) FROM cuenta_cuentas a2 WHERE a2.user_id = a.user_id)))
                WHERE a.user_id = ? GROUP BY a.id");
            $stmtBalances->execute([$userId]);
            $saldo = 0;
            $totalEsperado = 0;
            foreach ($stmtBalances->fetchAll(PDO::FETCH_ASSOC) as $balance) {
                $saldo += convertCurrencyAmount($pdo, (float)$balance['saldo'], $balance['moneda'], 'COP');
                $totalEsperado += convertCurrencyAmount($pdo, (float)$balance['total_esperado'], $balance['moneda'], 'COP');
            }
        }

        // Rendimiento proyectado mensual y anual al saldo actual
        $rendimientoMensual = $saldo * ($tasa / 100) / 12;
        $rendimientoAnual = $saldo * ($tasa / 100);
        $porcentaje_salario = floatval($cfg['porcentaje_salario'] ?? 0.00);

        echo json_encode([
            'saldo' => $saldo,
            'total_depositos' => $totalDepositos,
            'total_retiros' => $totalRetiros,
            'total_rendimientos' => $totalRendimientos,
            'total_interes_prestamos' => $totalInteresPrestamos,
            'total_gastos' => $totalGastos,
            'total_nomina' => $totalNomina,
            'total_esperado' => $totalEsperado,
            'rendimiento_mensual_proyectado' => round($rendimientoMensual, 2),
            'rendimiento_anual_proyectado' => round($rendimientoAnual, 2),
            'tasa_rendimiento' => $tasa,
            'porcentaje_salario' => $porcentaje_salario,
            'ibc_ea' => floatval($cfg['ibc_ea'] ?? 19.51),
            'tasa_usura_ea' => floatval($cfg['tasa_usura_ea'] ?? 29.27),
            'participacion_usuario' => floatval($cfg['participacion_usuario'] ?? 50.00),
            'nombre_banco' => $account['nombre'] ?? ($cfg['nombre_banco'] ?? 'Cuenta Alto Rendimiento'),
            'moneda' => $account['moneda'] ?? 'COP',
        ]);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['error' => 'Error 500: ' . $e->getMessage()]);
    }
}

function addMovimiento($data) {
    global $pdo;
    $userId = $_SESSION['user_id'];

    $tipos_validos = ['deposito', 'retiro', 'rendimiento', 'interes_prestamo', 'gasto', 'nomina', 'ingreso_esperado'];
    if (empty($data['tipo']) || !in_array($data['tipo'], $tipos_validos)) {
        http_response_code(400);
        echo json_encode(['error' => 'Tipo inválido']);
        return;
    }

    $monto = round(floatval($data['monto'] ?? 0), 2);
    if ($monto <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'El monto debe ser mayor a 0']);
        return;
    }

    $accountId = (int)($data['account_id'] ?? ensureBankAccountSchema($pdo, $userId));
    $stmtAccount = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmtAccount->execute([$accountId, $userId]);
    $currency = $stmtAccount->fetchColumn();
    if (!$currency) {
        http_response_code(400);
        echo json_encode(['error' => 'La cuenta seleccionada no existe.']);
        return;
    }
    try {
        $amountCop = convertCurrencyAmount($pdo, $monto, $currency, 'COP');
    } catch (Exception $e) {
        http_response_code(502);
        echo json_encode(['error' => $e->getMessage()]);
        return;
    }

    $fecha = !empty($data['fecha']) ? $data['fecha'] : date('Y-m-d');
    if (!isValidDate($fecha)) {
        http_response_code(400);
        echo json_encode(['error' => 'Fecha inválida.']);
        return;
    }
    $notas = !empty($data['notas']) ? trim($data['notas']) : null;
    $ref = !empty($data['inversion_ref']) ? trim($data['inversion_ref']) : null;

    $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, account_id, tipo, monto, monto_cop, fecha, notas, inversion_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([$userId, $accountId, $data['tipo'], $monto, $amountCop, $fecha, $notas, $ref]);

    $id = $pdo->lastInsertId();
    $stmt = $pdo->prepare("SELECT * FROM cuenta_movimientos WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    http_response_code(201);
    echo json_encode($stmt->fetch(PDO::FETCH_ASSOC));
}

function updateMovimiento($data) {
    global $pdo;
    $userId = $_SESSION['user_id'];

    if (empty($data['id'])) {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        return;
    }

    $tipos_validos = ['deposito', 'retiro', 'rendimiento', 'interes_prestamo', 'gasto', 'nomina', 'ingreso_esperado'];
    if (!empty($data['tipo']) && !in_array($data['tipo'], $tipos_validos)) {
        http_response_code(400);
        echo json_encode(['error' => 'Tipo inválido']);
        return;
    }

    $fields = [];
    $params = [];

    if (isset($data['tipo'])) { $fields[] = 'tipo = ?'; $params[] = $data['tipo']; }
    if (isset($data['monto'])) { $fields[] = 'monto = ?'; $params[] = floatval($data['monto']); }
    if (isset($data['fecha'])) { $fields[] = 'fecha = ?'; $params[] = $data['fecha']; }
    if (array_key_exists('notas', $data)) { $fields[] = 'notas = ?'; $params[] = $data['notas']; }
    if (array_key_exists('inversion_ref', $data)) { $fields[] = 'inversion_ref = ?'; $params[] = $data['inversion_ref']; }
    if (isset($data['monto'])) {
        $stmtAccount = $pdo->prepare("SELECT a.moneda FROM cuenta_movimientos m
            JOIN cuenta_cuentas a ON a.id = m.account_id AND a.user_id = m.user_id
            WHERE m.id = ? AND m.user_id = ?");
        $stmtAccount->execute([$data['id'], $userId]);
        $currency = $stmtAccount->fetchColumn() ?: 'COP';
        try {
            $fields[] = 'monto_cop = ?';
            $params[] = convertCurrencyAmount($pdo, (float)$data['monto'], $currency, 'COP');
        } catch (Exception $e) {
            http_response_code(502);
            echo json_encode(['error' => $e->getMessage()]);
            return;
        }
    }

    if (empty($fields)) {
        http_response_code(400);
        echo json_encode(['error' => 'No hay campos para actualizar']);
        return;
    }

    $params[] = $data['id'];
    $params[] = $userId;
    $sql = "UPDATE cuenta_movimientos SET " . implode(', ', $fields) . " WHERE id = ? AND user_id = ?";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);

    $stmt2 = $pdo->prepare("SELECT * FROM cuenta_movimientos WHERE id = ? AND user_id = ?");
    $stmt2->execute([$data['id'], $userId]);
    echo json_encode($stmt2->fetch(PDO::FETCH_ASSOC));
}

function deleteMovimiento() {
    global $pdo;
    $userId = $_SESSION['user_id'];
    $data = json_decode(file_get_contents('php://input'), true);
    if (empty($data['id'])) { http_response_code(400); echo json_encode(['error' => 'ID requerido']); return; }

    $stmt = $pdo->prepare("DELETE FROM cuenta_movimientos WHERE id = ? AND user_id = ?");
    $stmt->execute([$data['id'], $userId]);
    echo json_encode(['success' => $stmt->rowCount() > 0]);
}

function isValidDate($date) {
    $parsed = DateTime::createFromFormat('!Y-m-d', (string)$date);
    return $parsed && $parsed->format('Y-m-d') === $date;
}
?>
