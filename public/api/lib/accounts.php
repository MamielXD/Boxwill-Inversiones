<?php

function ensureBankAccountSchema($pdo, $userId, $defaultName = 'Cuenta Alto Rendimiento') {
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
    try { $pdo->exec("ALTER TABLE cuenta_movimientos ADD COLUMN account_id INT NULL"); } catch (Exception $e) {}
    try { $pdo->exec("ALTER TABLE cuenta_movimientos ADD COLUMN monto_cop DECIMAL(20,2) NULL"); } catch (Exception $e) {}
    $pdo->exec("CREATE TABLE IF NOT EXISTS cuenta_cuentas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        nombre VARCHAR(100) NOT NULL,
        moneda CHAR(3) NOT NULL DEFAULT 'COP',
        tipo ENUM('banco', 'broker') NOT NULL DEFAULT 'banco',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY user_account_name (user_id, nombre)
    )");
    try { $pdo->exec("ALTER TABLE cuenta_cuentas ADD COLUMN tipo ENUM('banco', 'broker') NOT NULL DEFAULT 'banco' AFTER moneda"); } catch (Exception $e) {}

    $stmt = $pdo->prepare("SELECT id FROM cuenta_cuentas WHERE user_id = ? ORDER BY id LIMIT 1");
    $stmt->execute([$userId]);
    $accountId = $stmt->fetchColumn();
    if (!$accountId) {
        $pdo->prepare("INSERT IGNORE INTO cuenta_cuentas (user_id, nombre, moneda) VALUES (?, ?, 'COP')")->execute([$userId, $defaultName]);
        $stmt->execute([$userId]);
        $accountId = $stmt->fetchColumn();
    }
    $pdo->prepare("UPDATE cuenta_movimientos SET account_id = ?, monto_cop = COALESCE(monto_cop, monto) WHERE user_id = ? AND account_id IS NULL")
        ->execute([$accountId, $userId]);
    return (int)$accountId;
}

