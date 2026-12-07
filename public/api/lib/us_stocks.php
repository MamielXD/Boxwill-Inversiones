<?php

function ensureUSStockTables($pdo) {
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_operaciones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        account_id INT NOT NULL,
        simbolo VARCHAR(12) NOT NULL,
        empresa VARCHAR(120) NOT NULL,
        tipo ENUM('compra','venta') NOT NULL,
        cantidad DECIMAL(20,8) NOT NULL,
        precio DECIMAL(20,8) NOT NULL,
        comision DECIMAL(20,8) NOT NULL DEFAULT 0,
        fecha DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX user_symbol_date (user_id, simbolo, fecha, id)
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_cotizaciones (
        simbolo VARCHAR(12) PRIMARY KEY,
        precio DECIMAL(20,8) NOT NULL,
        actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_dividendos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        account_id INT NOT NULL,
        simbolo VARCHAR(12) NOT NULL,
        bruto_usd DECIMAL(20,2) NOT NULL,
        retencion_usd DECIMAL(20,2) NOT NULL DEFAULT 0,
        neto_usd DECIMAL(20,2) NOT NULL,
        monto_cop DECIMAL(20,2) NOT NULL,
        tasa_usd_cop DECIMAL(20,8) NOT NULL,
        fecha DATE NOT NULL,
        notas TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX user_dividend_date (user_id, fecha, id)
    )");
}

