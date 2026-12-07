<?php

function ensureCurrencyTables($pdo) {
    $pdo->exec("CREATE TABLE IF NOT EXISTS currency_rates (
        base_currency CHAR(3) NOT NULL,
        quote_currency CHAR(3) NOT NULL,
        rate DECIMAL(20,10) NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (base_currency, quote_currency)
    )");
}

function getExchangeRate($pdo, $baseCurrency, $quoteCurrency) {
    $baseCurrency = strtoupper($baseCurrency);
    $quoteCurrency = strtoupper($quoteCurrency);
    if ($baseCurrency === $quoteCurrency) return 1.0;

    ensureCurrencyTables($pdo);
    $stmt = $pdo->prepare("SELECT rate, updated_at FROM currency_rates WHERE base_currency = ? AND quote_currency = ?");
    $stmt->execute([$baseCurrency, $quoteCurrency]);
    $cached = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($cached && strtotime($cached['updated_at']) > time() - 3600) {
        return (float)$cached['rate'];
    }

    $context = stream_context_create([
        'http' => [
            'timeout' => 8,
            'ignore_errors' => true,
            'header' => "User-Agent: Boxwill-Inversiones/1.0\r\n"
        ]
    ]);
    $response = @file_get_contents("https://open.er-api.com/v6/latest/{$baseCurrency}", false, $context);
    if ($response === false) {
        throw new RuntimeException('No fue posible consultar el tipo de cambio.');
    }

    $data = json_decode($response, true);
    $rate = $data['rates'][$quoteCurrency] ?? null;
    if (($data['result'] ?? '') !== 'success' || !is_numeric($rate) || (float)$rate <= 0) {
        throw new RuntimeException('El proveedor no devolvió un tipo de cambio válido.');
    }

    $stmt = $pdo->prepare("INSERT INTO currency_rates (base_currency, quote_currency, rate) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE rate = VALUES(rate), updated_at = CURRENT_TIMESTAMP");
    $stmt->execute([$baseCurrency, $quoteCurrency, $rate]);
    return (float)$rate;
}

function convertCurrencyAmount($pdo, $amount, $fromCurrency, $toCurrency) {
    return (float)$amount * getExchangeRate($pdo, $fromCurrency, $toCurrency);
}
