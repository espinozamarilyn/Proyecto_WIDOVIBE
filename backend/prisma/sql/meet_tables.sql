-- ChatMod Meet: tablas nuevas para salas e invitaciones.
-- Alternativa manual a `npx prisma db push`.

CREATE TABLE IF NOT EXISTS `reuniones` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `codigo` VARCHAR(64) NOT NULL,
  `nombre` VARCHAR(100) NOT NULL,
  `creador_id` BIGINT UNSIGNED NOT NULL,
  `estado` ENUM('activa', 'finalizada') NOT NULL DEFAULT 'activa',
  `acceso_por_enlace` BOOLEAN NOT NULL DEFAULT TRUE,
  `creado_en` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `finalizado_en` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigo` (`codigo`),
  KEY `idx_reuniones_creador_estado` (`creador_id`, `estado`, `creado_en`),
  CONSTRAINT `reuniones_ibfk_1` FOREIGN KEY (`creador_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reuniones_participantes` (
  `reunion_id` BIGINT UNSIGNED NOT NULL,
  `usuario_id` BIGINT UNSIGNED NOT NULL,
  `invitado_por` BIGINT UNSIGNED NULL,
  `rol` ENUM('anfitrion', 'invitado') NOT NULL DEFAULT 'invitado',
  `estado` ENUM('invitado', 'participando', 'salio') NOT NULL DEFAULT 'invitado',
  `invitado_en` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `unido_en` DATETIME NULL,
  `salio_en` DATETIME NULL,
  PRIMARY KEY (`reunion_id`, `usuario_id`),
  KEY `idx_reuniones_participantes_usuario_estado` (`usuario_id`, `estado`),
  CONSTRAINT `reuniones_participantes_ibfk_1` FOREIGN KEY (`reunion_id`) REFERENCES `reuniones` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT `reuniones_participantes_ibfk_2` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
