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

$userId = (int)$_SESSION['user_id'];
ensureBankAccountSchema($pdo, $userId);
ensureCurrencyTables($pdo);
ensureUSStockTables($pdo);

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    getPortfolio($pdo, $userId, !empty($_GET['refresh']));
} elseif ($method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true) ?? [];
    if (($data['action'] ?? '') === 'dividendo') {
        addDividend($pdo, $userId, $data);
    } elseif (($data['action'] ?? '') === 'operacion') {
        addTrade($pdo, $userId, $data);
    } else {
        http_response_code(400);
        echo json_encode(['error' => 'Acción no válida.']);
    }
} else {
    http_response_code(405);
    echo json_encode(['error' => 'Método no permitido']);
}

function getPortfolio($pdo, $userId, $forceRefresh = false) {
    $stmt = $pdo->prepare("SELECT t.*, a.nombre AS cuenta_nombre
        FROM acciones_usa_operaciones t
        JOIN cuenta_cuentas a ON a.id = t.account_id AND a.user_id = t.user_id
        WHERE t.user_id = ? ORDER BY t.fecha DESC, t.id DESC");
    $stmt->execute([$userId]);
    $trades = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare("SELECT d.*, a.nombre AS cuenta_nombre FROM acciones_usa_dividendos d
        JOIN cuenta_cuentas a ON a.id = d.account_id AND a.user_id = d.user_id
        WHERE d.user_id = ? ORDER BY d.fecha DESC, d.id DESC LIMIT 100");
    $stmt->execute([$userId]);
    $dividends = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare("SELECT COALESCE(SUM(bruto_usd), 0) AS bruto_usd,
        COALESCE(SUM(retencion_usd), 0) AS retencion_usd,
        COALESCE(SUM(neto_usd), 0) AS neto_usd,
        COALESCE(SUM(monto_cop), 0) AS neto_cop
        FROM acciones_usa_dividendos WHERE user_id = ?");
    $stmt->execute([$userId]);
    $dividendTotals = $stmt->fetch(PDO::FETCH_ASSOC);

    $holdings = [];
    foreach (array_reverse($trades) as $trade) {
        $symbol = $trade['simbolo'];
        $key = $symbol . ':' . $trade['account_id'];
        if (!isset($holdings[$key])) {
            $holdings[$key] = [
                'simbolo' => $symbol, 'empresa' => $trade['empresa'],
                'account_id' => (int)$trade['account_id'], 'cuenta_nombre' => $trade['cuenta_nombre'],
                'cantidad' => 0.0, 'costo_base' => 0.0, 'ganancia_realizada' => 0.0
            ];
        }
        $quantity = (float)$trade['cantidad'];
        $price = (float)$trade['precio'];
        $fees = (float)$trade['comision'];
        if ($trade['tipo'] === 'compra') {
            $holdings[$key]['cantidad'] += $quantity;
            $holdings[$key]['costo_base'] += $quantity * $price + $fees;
        } else {
            $held = $holdings[$key]['cantidad'];
            $costPerShare = $held > 0 ? $holdings[$key]['costo_base'] / $held : 0;
            $soldCost = $costPerShare * $quantity;
            $holdings[$key]['costo_base'] -= $soldCost;
            $holdings[$key]['cantidad'] -= $quantity;
            $holdings[$key]['ganancia_realizada'] += $quantity * $price - $fees - $soldCost;
        }
    }

    $positions = [];
    $quoteErrors = [];
    $totalValue = 0.0;
    $totalCost = 0.0;
    $allQuotesAvailable = true;
    $totalRealized = 0.0;
    foreach ($holdings as $holding) $totalRealized += $holding['ganancia_realizada'];
    foreach ($holdings as $holding) {
        $symbol = $holding['simbolo'];
        if ($holding['cantidad'] <= 0.00000001) continue;
        [$price, $quotedAt, $error] = getMarketQuote($pdo, $symbol, $forceRefresh);
        if ($error) $quoteErrors[$symbol] = $error;
        $marketValue = $price === null ? null : $holding['cantidad'] * $price;
        $unrealized = $marketValue === null ? null : $marketValue - $holding['costo_base'];
        if ($marketValue !== null) $totalValue += $marketValue;
        else $allQuotesAvailable = false;
        $totalCost += $holding['costo_base'];
        $positions[] = [
            'simbolo' => $symbol, 'empresa' => $holding['empresa'],
            'account_id' => $holding['account_id'], 'cuenta_nombre' => $holding['cuenta_nombre'],
            'cantidad' => round($holding['cantidad'], 8),
            'costo_base' => round($holding['costo_base'], 2),
            'precio_actual' => $price, 'valor_mercado' => $marketValue === null ? null : round($marketValue, 2),
            'ganancia_no_realizada' => $unrealized === null ? null : round($unrealized, 2),
            'ganancia_realizada' => round($holding['ganancia_realizada'], 2),
            'cotizado_en' => $quotedAt
        ];
    }

    $fxError = null;
    $usdCop = null;
    if ($positions) {
        try {
            $usdCop = getExchangeRate($pdo, 'USD', 'COP');
        } catch (Exception $e) {
            $fxError = $e->getMessage();
        }
    }

    echo json_encode([
        'moneda' => 'USD', 'usd_cop' => $usdCop,
        'valor_mercado' => $allQuotesAvailable ? round($totalValue, 2) : null,
        'costo_base' => round($totalCost, 2), 'ganancia_realizada' => round($totalRealized, 2),
        'ganancia_no_realizada' => $allQuotesAvailable ? round($totalValue - $totalCost, 2) : null,
        'valor_mercado_cop' => !$positions ? 0 : (!$allQuotesAvailable || $usdCop === null ? null : round($totalValue * $usdCop, 2)),
        'posiciones' => $positions, 'operaciones' => $trades,
        'dividendos' => $dividends, 'totales_dividendos' => $dividendTotals,
        'errores_cotizacion' => $quoteErrors, 'error_tipo_cambio' => $fxError,
        'fuente_cotizacion' => 'Yahoo Finance (cotización de mercado, puede tener retraso)'
    ]);
}

function getMarketQuote($pdo, $symbol, $forceRefresh = false) {
    $cached = null;
    $stmt = $pdo->prepare("SELECT precio, actualizado_en FROM acciones_usa_cotizaciones WHERE simbolo = ?");
    $stmt->execute([$symbol]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($row) $cached = $row;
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
    $price = $data['chart']['result'][0]['meta']['regularMarketPrice'] ?? null;
    if (is_numeric($price) && (float)$price > 0) {
        $stmt = $pdo->prepare("INSERT INTO acciones_usa_cotizaciones (simbolo, precio) VALUES (?, ?)
            ON DUPLICATE KEY UPDATE precio = VALUES(precio), actualizado_en = CURRENT_TIMESTAMP");
        $stmt->execute([$symbol, $price]);
        return [(float)$price, date(DATE_ATOM), null];
    }
    if ($cached) {
        return [(float)$cached['precio'], $cached['actualizado_en'], 'No se pudo actualizar la cotización; se muestra la última guardada.'];
    }
    return [null, null, 'No se pudo obtener una cotización para ' . $symbol . '.'];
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
    $dateInput = $data['fecha'] ?? date('Y-m-d');
    $date = is_string($dateInput) ? $dateInput : '';

    if (!preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) || $name === '' || strlen($name) > 120 ||
        !in_array($type, ['compra', 'venta'], true) || $quantity <= 0 || $price <= 0 || $fees < 0 ||
        $accountId <= 0 || !isValidTradeDate($date)) {
        http_response_code(400);
        echo json_encode(['error' => 'Completa símbolo, empresa, tipo, cuenta USD y valores mayores que cero.']);
        return;
    }

    $stmt = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$accountId, $userId]);
    $currency = $stmt->fetchColumn();
    if ($currency !== 'USD') {
        http_response_code(400);
        echo json_encode(['error' => 'Las operaciones de acciones USA deben usar una cuenta en USD.']);
        return;
    }

    try {
        $usdCop = getExchangeRate($pdo, 'USD', 'COP');
        $pdo->beginTransaction();
        $amount = round($quantity * $price + ($type === 'compra' ? $fees : -$fees), 2);
        if ($amount <= 0) throw new InvalidArgumentException('La comisión no puede ser mayor que el valor de venta.');

        if ($type === 'compra') {
            $stmt = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo IN ('deposito','rendimiento','interes_prestamo') THEN monto
                WHEN tipo IN ('retiro','gasto','nomina') THEN -monto ELSE 0 END), 0)
                FROM cuenta_movimientos WHERE user_id = ? AND account_id = ?");
            $stmt->execute([$userId, $accountId]);
            if ((float)$stmt->fetchColumn() < $amount) throw new InvalidArgumentException('Saldo USD insuficiente en la cuenta seleccionada.');
        } else {
            $stmt = $pdo->prepare("SELECT COALESCE(SUM(CASE WHEN tipo = 'compra' THEN cantidad ELSE -cantidad END), 0)
                FROM acciones_usa_operaciones WHERE user_id = ? AND simbolo = ? AND account_id = ?");
            $stmt->execute([$userId, $symbol, $accountId]);
            if ((float)$stmt->fetchColumn() + 0.00000001 < $quantity) throw new InvalidArgumentException('No tienes suficientes fracciones de esa acción para vender.');
        }

        $stmt = $pdo->prepare("INSERT INTO acciones_usa_operaciones (user_id, account_id, simbolo, empresa, tipo, cantidad, precio, comision, fecha)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $symbol, $name, $type, $quantity, $price, $fees, $date]);
        $movementType = $type === 'compra' ? 'retiro' : 'deposito';
        $note = ucfirst($type) . " de {$quantity} {$symbol} a USD {$price}; comisión USD {$fees}; tasa USD/COP {$usdCop}";
        $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos (user_id, account_id, tipo, monto, monto_cop, fecha, inversion_ref, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $movementType, $amount, round($amount * $usdCop, 2), $date, $symbol, $note]);
        $pdo->commit();
        http_response_code(201);
        echo json_encode(['success' => true, 'usd_cop_aplicado' => $usdCop]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code($e instanceof InvalidArgumentException ? 400 : 502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}

function isValidTradeDate($date) {
    if (!is_string($date)) return false;
    $parsed = DateTime::createFromFormat('!Y-m-d', (string)$date);
    return $parsed && $parsed->format('Y-m-d') === $date;
}

function addDividend($pdo, $userId, $data) {
    $symbolInput = $data['simbolo'] ?? '';
    $accountInput = $data['account_id'] ?? null;
    $grossInput = $data['bruto_usd'] ?? null;
    $withholdingInput = $data['retencion_usd'] ?? 0;
    $dateInput = $data['fecha'] ?? date('Y-m-d');
    $notesInput = $data['notas'] ?? '';
    $symbol = is_string($symbolInput) ? strtoupper(trim($symbolInput)) : '';
    $accountId = is_numeric($accountInput) ? (int)$accountInput : 0;
    $gross = is_numeric($grossInput) ? round((float)$grossInput, 2) : 0;
    $withholding = is_numeric($withholdingInput) ? round((float)$withholdingInput, 2) : -1;
    $date = is_string($dateInput) ? $dateInput : '';
    $notes = is_string($notesInput) ? trim($notesInput) : '';
    if (!preg_match('/^[A-Z0-9.^-]{1,12}$/', $symbol) || $accountId <= 0 ||
        $gross <= 0 || $withholding < 0 || $withholding > $gross || !isValidTradeDate($date)) {
        http_response_code(400);
        echo json_encode(['error' => 'Indica ticker, cuenta USD, dividendo bruto mayor que cero, retención entre cero y el bruto, y fecha válida.']);
        return;
    }

    $stmt = $pdo->prepare("SELECT moneda FROM cuenta_cuentas WHERE id = ? AND user_id = ?");
    $stmt->execute([$accountId, $userId]);
    if ($stmt->fetchColumn() !== 'USD') {
        http_response_code(400);
        echo json_encode(['error' => 'Los dividendos de acciones USA deben registrarse en una cuenta USD.']);
        return;
    }

    try {
        $rate = getExchangeRate($pdo, 'USD', 'COP');
        $net = round($gross - $withholding, 2);
        $netCop = round($net * $rate, 2);
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("INSERT INTO acciones_usa_dividendos
            (user_id, account_id, simbolo, bruto_usd, retencion_usd, neto_usd, monto_cop, tasa_usd_cop, fecha, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $accountId, $symbol, $gross, $withholding, $net, $netCop, $rate, $date, $notes ?: null]);
        if ($net > 0) {
            $description = "Dividendo {$symbol}; bruto USD {$gross}; retención USD {$withholding}; tasa USD/COP {$rate}";
            $stmt = $pdo->prepare("INSERT INTO cuenta_movimientos
                (user_id, account_id, tipo, monto, monto_cop, fecha, inversion_ref, notas)
                VALUES (?, ?, 'deposito', ?, ?, ?, ?, ?)");
            $stmt->execute([$userId, $accountId, $net, $netCop, $date, $symbol, $description]);
        }
        $pdo->commit();
        http_response_code(201);
        echo json_encode([
            'success' => true, 'bruto_usd' => $gross, 'retencion_usd' => $withholding,
            'neto_usd' => $net, 'tasa_usd_cop' => $rate
        ]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(502);
        echo json_encode(['error' => $e->getMessage()]);
    }
}
