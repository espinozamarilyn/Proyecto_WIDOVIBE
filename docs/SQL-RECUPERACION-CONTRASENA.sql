-- Wydovibe: almacenamiento seguro de enlaces de recuperación de contraseña.
-- Ejecutar una sola vez sobre la base de datos `wydovibe` antes de desplegar
-- el backend actualizado. No modifica ni elimina datos existentes.

CREATE TABLE IF NOT EXISTS tokens_recuperacion (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    usuario_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expira_en DATETIME(0) NOT NULL,
    usado_en DATETIME(0) NULL DEFAULT NULL,
    creado_en TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_tokens_recuperacion_hash (token_hash),
    KEY idx_tokens_recuperacion_usuario_fecha (usuario_id, creado_en),
    CONSTRAINT fk_tokens_recuperacion_usuario
        FOREIGN KEY (usuario_id)
        REFERENCES usuarios (id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

-- Comprobación rápida posterior a la ejecución:
SHOW CREATE TABLE tokens_recuperacion;
