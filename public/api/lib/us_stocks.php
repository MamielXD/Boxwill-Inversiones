<?php

function ensureUSStockTables($pdo) {
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_operaciones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        account_id INT NOT NULL,
        mercado VARCHAR(16) NOT NULL DEFAULT 'usa',
        moneda CHAR(3) NOT NULL DEFAULT 'USD',
        simbolo VARCHAR(12) NOT NULL,
        empresa VARCHAR(120) NOT NULL,
        tipo ENUM('compra','venta') NOT NULL,
        cantidad DECIMAL(20,8) NOT NULL,
        precio DECIMAL(20,8) NOT NULL,
        comision DECIMAL(20,8) NOT NULL DEFAULT 0,
        monto_cop DECIMAL(20,2) NULL,
        tasa_cop DECIMAL(20,8) NULL,
        movimiento_id INT NULL,
        fecha DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX user_market_symbol_date (user_id, mercado, simbolo, fecha, id)
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_cotizaciones (
        simbolo VARCHAR(12) PRIMARY KEY,
        moneda CHAR(3) NOT NULL DEFAULT 'USD',
        precio DECIMAL(20,8) NOT NULL,
        actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_dividendos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        account_id INT NOT NULL,
        mercado VARCHAR(16) NOT NULL DEFAULT 'usa',
        moneda CHAR(3) NOT NULL DEFAULT 'USD',
        simbolo VARCHAR(12) NOT NULL,
        bruto_usd DECIMAL(20,2) NOT NULL,
        retencion_usd DECIMAL(20,2) NOT NULL DEFAULT 0,
        neto_usd DECIMAL(20,2) NOT NULL,
        monto_cop DECIMAL(20,2) NOT NULL,
        tasa_usd_cop DECIMAL(20,8) NOT NULL,
        fecha DATE NOT NULL,
        notas TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX user_market_dividend_date (user_id, mercado, fecha, id)
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS acciones_usa_migraciones_legacy (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        inversion_id INT NOT NULL,
        account_id INT NOT NULL,
        mercado VARCHAR(16) NOT NULL,
        moneda CHAR(3) NOT NULL,
        simbolo VARCHAR(12) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY user_legacy_investment (user_id, inversion_id)
    )");

    foreach ([
        "ALTER TABLE acciones_usa_operaciones ADD COLUMN mercado VARCHAR(16) NOT NULL DEFAULT 'usa' AFTER account_id",
        "ALTER TABLE acciones_usa_operaciones ADD COLUMN moneda CHAR(3) NOT NULL DEFAULT 'USD' AFTER mercado",
        "ALTER TABLE acciones_usa_operaciones ADD COLUMN monto_cop DECIMAL(20,2) NULL AFTER comision",
        "ALTER TABLE acciones_usa_operaciones ADD COLUMN tasa_cop DECIMAL(20,8) NULL AFTER monto_cop",
        "ALTER TABLE acciones_usa_operaciones ADD COLUMN movimiento_id INT NULL AFTER tasa_cop",
        "ALTER TABLE acciones_usa_cotizaciones ADD COLUMN moneda CHAR(3) NOT NULL DEFAULT 'USD' AFTER simbolo",
        "ALTER TABLE acciones_usa_dividendos ADD COLUMN mercado VARCHAR(16) NOT NULL DEFAULT 'usa' AFTER account_id",
        "ALTER TABLE acciones_usa_dividendos ADD COLUMN moneda CHAR(3) NOT NULL DEFAULT 'USD' AFTER mercado"
    ] as $migration) {
        try { $pdo->exec($migration); } catch (Exception $e) {}
    }

    $pdo->exec("UPDATE acciones_usa_operaciones o
        JOIN cuenta_movimientos m
            ON m.user_id = o.user_id
            AND m.account_id = o.account_id
            AND m.inversion_ref = o.simbolo
            AND m.fecha = o.fecha
            AND m.tipo = CASE WHEN o.tipo = 'compra' THEN 'retiro' ELSE 'deposito' END
            AND ABS(m.monto - CASE WHEN o.tipo = 'compra'
                THEN o.cantidad * o.precio + o.comision
                ELSE o.cantidad * o.precio - o.comision END) < 0.011
            AND m.notas LIKE CONCAT('%', o.simbolo, '%')
            AND (m.notas LIKE 'Compra de %' OR m.notas LIKE 'Venta de %')
        SET o.monto_cop = m.monto_cop,
            o.tasa_cop = m.monto_cop / m.monto
        WHERE o.monto_cop IS NULL AND m.monto_cop IS NOT NULL AND m.monto > 0");
}

