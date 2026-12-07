-- Wydovibe: migración de integración unificada (Chat + Comunidades + Meet)
-- Requisito: la tabla proyectos_integrados ya existe en la base chatmod.
-- Ejecutar una sola vez o volver a ejecutar de forma segura (IF NOT EXISTS / INSERT IGNORE).
-- Realiza una copia de seguridad de chatmod antes de ejecutar.

USE chatmod;

CREATE TABLE IF NOT EXISTS proyectos_integrados_permisos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    permiso VARCHAR(40) NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_proyecto_permiso (proyecto_id, permiso),
    KEY idx_proyecto_permisos_proyecto (proyecto_id),
    CONSTRAINT fk_proyecto_permiso_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_usuarios (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    usuario_externo_id VARCHAR(120) NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    correo VARCHAR(150) NULL,
    foto_url VARCHAR(500) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_integraciones_usuario_externo (proyecto_id, usuario_externo_id),
    KEY idx_integraciones_usuarios_proyecto_fecha (proyecto_id, creado_en),
    CONSTRAINT fk_integraciones_usuarios_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_conversaciones (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    asunto VARCHAR(160) NULL,
    tipo VARCHAR(20) NOT NULL DEFAULT 'soporte',
    estado VARCHAR(20) NOT NULL DEFAULT 'abierta',
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_conversaciones_usuario (proyecto_id, usuario_integracion_id, actualizado_en),
    KEY idx_integraciones_conversaciones_tipo (proyecto_id, tipo, actualizado_en),
    CONSTRAINT fk_integraciones_conversaciones_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_conversaciones_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Compatibilidad con la primera versión de la integración, que no tenía tipo ni participantes.
SET @wy_tipo_existe := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'integraciones_conversaciones' AND COLUMN_NAME = 'tipo'
);
SET @wy_sql := IF(@wy_tipo_existe = 0,
    'ALTER TABLE integraciones_conversaciones ADD COLUMN tipo VARCHAR(20) NOT NULL DEFAULT ''soporte'' AFTER asunto',
    'SELECT 1'
);
PREPARE wy_stmt FROM @wy_sql;
EXECUTE wy_stmt;
DEALLOCATE PREPARE wy_stmt;

SET @wy_indice_tipo_existe := (
    SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'integraciones_conversaciones' AND INDEX_NAME = 'idx_integraciones_conversaciones_tipo'
);
SET @wy_sql := IF(@wy_indice_tipo_existe = 0,
    'CREATE INDEX idx_integraciones_conversaciones_tipo ON integraciones_conversaciones (proyecto_id, tipo, actualizado_en)',
    'SELECT 1'
);
PREPARE wy_stmt FROM @wy_sql;
EXECUTE wy_stmt;
DEALLOCATE PREPARE wy_stmt;

CREATE TABLE IF NOT EXISTS integraciones_participantes_conversacion (
    conversacion_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    unido_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ultimo_leido_en DATETIME NULL,
    PRIMARY KEY (conversacion_id, usuario_integracion_id),
    KEY idx_integraciones_participantes_usuario (usuario_integracion_id, unido_en),
    CONSTRAINT fk_integraciones_participantes_conversacion FOREIGN KEY (conversacion_id)
        REFERENCES integraciones_conversaciones(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_participantes_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- El titular de cada conversación antigua queda registrado como participante.
INSERT IGNORE INTO integraciones_participantes_conversacion (conversacion_id, usuario_integracion_id, unido_en)
SELECT id, usuario_integracion_id, creado_en FROM integraciones_conversaciones;

CREATE TABLE IF NOT EXISTS integraciones_mensajes (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    conversacion_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    autor_tipo VARCHAR(20) NOT NULL DEFAULT 'usuario',
    contenido TEXT NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_mensajes_conversacion (proyecto_id, conversacion_id, creado_en),
    CONSTRAINT fk_integraciones_mensajes_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_mensajes_conversacion FOREIGN KEY (conversacion_id)
        REFERENCES integraciones_conversaciones(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_mensajes_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_comunidades (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    descripcion TEXT NULL,
    privacidad VARCHAR(20) NOT NULL DEFAULT 'publica',
    creador_usuario_id BIGINT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_comunidades_proyecto (proyecto_id, privacidad, nombre),
    KEY idx_integraciones_comunidades_creador (creador_usuario_id),
    CONSTRAINT fk_integraciones_comunidades_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_comunidades_creador FOREIGN KEY (creador_usuario_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_miembros_comunidad (
    comunidad_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    rol VARCHAR(20) NOT NULL DEFAULT 'miembro',
    unido_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (comunidad_id, usuario_integracion_id),
    KEY idx_integraciones_miembros_usuario (usuario_integracion_id),
    CONSTRAINT fk_integraciones_miembros_comunidad FOREIGN KEY (comunidad_id)
        REFERENCES integraciones_comunidades(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_miembros_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_solicitudes_comunidad (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    comunidad_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    respondido_en DATETIME NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_integraciones_solicitud_comunidad_usuario (comunidad_id, usuario_integracion_id),
    KEY idx_integraciones_solicitudes_estado (proyecto_id, comunidad_id, estado),
    CONSTRAINT fk_integraciones_solicitudes_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_solicitudes_comunidad FOREIGN KEY (comunidad_id)
        REFERENCES integraciones_comunidades(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_solicitudes_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_canales (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    comunidad_id BIGINT UNSIGNED NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    descripcion VARCHAR(255) NULL,
    tipo VARCHAR(20) NOT NULL DEFAULT 'texto',
    orden INT NOT NULL DEFAULT 0,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_canales_comunidad (proyecto_id, comunidad_id, orden),
    KEY idx_integraciones_canales_creador (creado_por),
    CONSTRAINT fk_integraciones_canales_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_canales_comunidad FOREIGN KEY (comunidad_id)
        REFERENCES integraciones_comunidades(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_canales_creador FOREIGN KEY (creado_por)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_permisos_canal (
    canal_id BIGINT UNSIGNED NOT NULL,
    rol VARCHAR(20) NOT NULL,
    puede_ver BOOLEAN NOT NULL DEFAULT TRUE,
    puede_escribir BOOLEAN NOT NULL DEFAULT TRUE,
    puede_administrar BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (canal_id, rol),
    CONSTRAINT fk_integraciones_permisos_canal FOREIGN KEY (canal_id)
        REFERENCES integraciones_canales(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_mensajes_canal (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    canal_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    contenido TEXT NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_mensajes_canal (proyecto_id, canal_id, id),
    KEY idx_integraciones_mensajes_canal_usuario (usuario_integracion_id),
    CONSTRAINT fk_integraciones_mensajes_canal_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_mensajes_canal_canal FOREIGN KEY (canal_id)
        REFERENCES integraciones_canales(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_mensajes_canal_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_reuniones (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    codigo VARCHAR(64) NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    creador_usuario_id BIGINT UNSIGNED NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'activa',
    acceso_por_enlace BOOLEAN NOT NULL DEFAULT TRUE,
    max_participantes TINYINT UNSIGNED NOT NULL DEFAULT 6,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finalizado_en DATETIME NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_integraciones_reunion_codigo (proyecto_id, codigo),
    KEY idx_integraciones_reuniones_estado (proyecto_id, estado, creado_en),
    KEY idx_integraciones_reuniones_creador (creador_usuario_id, estado),
    CONSTRAINT fk_integraciones_reuniones_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_reuniones_creador FOREIGN KEY (creador_usuario_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_reuniones_participantes (
    reunion_id BIGINT UNSIGNED NOT NULL,
    usuario_integracion_id BIGINT UNSIGNED NOT NULL,
    rol VARCHAR(20) NOT NULL DEFAULT 'invitado',
    estado VARCHAR(20) NOT NULL DEFAULT 'invitado',
    invitado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    unido_en DATETIME NULL,
    salio_en DATETIME NULL,
    ultimo_latido DATETIME NULL,
    PRIMARY KEY (reunion_id, usuario_integracion_id),
    KEY idx_integraciones_meet_usuario_estado (usuario_integracion_id, estado),
    CONSTRAINT fk_integraciones_meet_participantes_reunion FOREIGN KEY (reunion_id)
        REFERENCES integraciones_reuniones(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_meet_participantes_usuario FOREIGN KEY (usuario_integracion_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integraciones_meet_senales (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    proyecto_id BIGINT UNSIGNED NOT NULL,
    reunion_id BIGINT UNSIGNED NOT NULL,
    remitente_usuario_id BIGINT UNSIGNED NOT NULL,
    destinatario_usuario_id BIGINT UNSIGNED NOT NULL,
    tipo VARCHAR(20) NOT NULL,
    payload LONGTEXT NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_integraciones_meet_senales_destino (proyecto_id, reunion_id, destinatario_usuario_id, id),
    KEY idx_integraciones_meet_senales_fecha (creado_en),
    CONSTRAINT fk_integraciones_meet_senales_proyecto FOREIGN KEY (proyecto_id)
        REFERENCES proyectos_integrados(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_meet_senales_reunion FOREIGN KEY (reunion_id)
        REFERENCES integraciones_reuniones(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_meet_senales_remitente FOREIGN KEY (remitente_usuario_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_integraciones_meet_senales_destinatario FOREIGN KEY (destinatario_usuario_id)
        REFERENCES integraciones_usuarios(id) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Permisos básicos para aplicaciones ya registradas. Los módulos Comunidad y Meet
-- deben habilitarse expresamente desde Administración -> Integraciones.
INSERT IGNORE INTO proyectos_integrados_permisos (proyecto_id, permiso)
SELECT id, 'session:create' FROM proyectos_integrados;
INSERT IGNORE INTO proyectos_integrados_permisos (proyecto_id, permiso)
SELECT id, 'chat:read' FROM proyectos_integrados;
INSERT IGNORE INTO proyectos_integrados_permisos (proyecto_id, permiso)
SELECT id, 'chat:write' FROM proyectos_integrados;
