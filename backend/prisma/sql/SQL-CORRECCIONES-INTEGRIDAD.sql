-- Wydovibe: correcciones de integridad y rate limiting compartido.
-- Ejecutar una sola vez en la base de datos chatmod después de una copia de seguridad.
-- No elimina registros ni modifica la estructura funcional de los módulos.
-- Requisitos: tablas mensajes, reportes y proyectos ya creadas.

USE chatmod;

-- 1. Contador distribuido para la traducción (sin almacenar IP en claro).
CREATE TABLE IF NOT EXISTS rate_limits_traduccion (
    ip_hash CHAR(64) NOT NULL,
    ventana_inicio BIGINT UNSIGNED NOT NULL,
    solicitudes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (ip_hash),
    INDEX idx_rate_limits_traduccion_actualizado (actualizado_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Conserva/protege la regla: un mensaje pertenece a una conversación O a un canal.
-- Si la restricción original chk_destino_mensaje ya existe, no se duplica.
SET @wy_msg_invalidos := (
    SELECT COUNT(*)
    FROM mensajes
    WHERE NOT (
        (conversacion_id IS NOT NULL AND canal_id IS NULL)
        OR
        (conversacion_id IS NULL AND canal_id IS NOT NULL)
    )
);
SET @wy_msg_check_existe := (
    SELECT COUNT(*)
    FROM information_schema.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'mensajes'
      AND CONSTRAINT_NAME = 'chk_destino_mensaje'
      AND CONSTRAINT_TYPE = 'CHECK'
);
SELECT @wy_msg_invalidos AS mensajes_con_destino_invalido;
SET @wy_sql := IF(
    @wy_msg_check_existe > 0,
    'SELECT ''La restricción chk_destino_mensaje ya existe.'' AS resultado',
    IF(
        @wy_msg_invalidos = 0,
        'ALTER TABLE mensajes ADD CONSTRAINT chk_destino_mensaje CHECK ((conversacion_id IS NOT NULL AND canal_id IS NULL) OR (conversacion_id IS NULL AND canal_id IS NOT NULL))',
        'SELECT ''No se añadió chk_destino_mensaje: corrige primero los mensajes inválidos indicados arriba.'' AS resultado'
    )
);
PREPARE wy_stmt FROM @wy_sql;
EXECUTE wy_stmt;
DEALLOCATE PREPARE wy_stmt;

-- 3. Un reporte debe referirse exactamente a un usuario o a un mensaje.
-- Si hay registros históricos inválidos, la restricción se pospone sin borrarlos.
SET @wy_reportes_invalidos := (
    SELECT COUNT(*)
    FROM reportes
    WHERE NOT (
        (usuario_reportado_id IS NOT NULL AND mensaje_reportado_id IS NULL)
        OR
        (usuario_reportado_id IS NULL AND mensaje_reportado_id IS NOT NULL)
    )
);
SET @wy_reportes_check_existe := (
    SELECT COUNT(*)
    FROM information_schema.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = 'reportes'
      AND CONSTRAINT_NAME = 'chk_reportes_destino'
      AND CONSTRAINT_TYPE = 'CHECK'
);
SELECT @wy_reportes_invalidos AS reportes_con_destino_invalido;
SET @wy_sql := IF(
    @wy_reportes_check_existe > 0,
    'SELECT ''La restricción chk_reportes_destino ya existe.'' AS resultado',
    IF(
        @wy_reportes_invalidos = 0,
        'ALTER TABLE reportes ADD CONSTRAINT chk_reportes_destino CHECK ((usuario_reportado_id IS NOT NULL AND mensaje_reportado_id IS NULL) OR (usuario_reportado_id IS NULL AND mensaje_reportado_id IS NOT NULL))',
        'SELECT ''No se añadió chk_reportes_destino: revisa los reportes inválidos indicados arriba; no se eliminó ningún registro.'' AS resultado'
    )
);
PREPARE wy_stmt FROM @wy_sql;
EXECUTE wy_stmt;
DEALLOCATE PREPARE wy_stmt;

-- 4. Consultas finales de verificación.
SELECT 'rate_limits_traduccion' AS tabla, COUNT(*) AS registros FROM rate_limits_traduccion;
SELECT CONSTRAINT_NAME, TABLE_NAME
FROM information_schema.TABLE_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = DATABASE()
  AND CONSTRAINT_TYPE = 'CHECK'
  AND CONSTRAINT_NAME IN ('chk_destino_mensaje', 'chk_reportes_destino')
ORDER BY TABLE_NAME, CONSTRAINT_NAME;
