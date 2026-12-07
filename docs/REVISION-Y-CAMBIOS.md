# Revisión técnica y cambios aplicados

## Integración externa unificada

- Una sola API bajo `/api/integraciones/v1`, con autenticación y permisos compartidos para Chat, Comunidades y Meet.
- Token de aplicación de 10 minutos y token de usuario externo de una hora.
- `GET /capabilities` informa qué módulos están habilitados para el proyecto.
- Chat permite conversaciones individuales y grupales entre usuarios del mismo proyecto y ofrece una bandeja de soporte servidor a servidor.
- Comunidades externas incluyen comunidades públicas/privadas, membresías, solicitudes, canales, mensajes y permisos por rol.
- Meet externo incluye reuniones, invitaciones por identificador externo, participantes, heartbeat y señalización WebRTC REST.
- Los datos de Chat, Comunidades y Meet integrados se mantienen en catorce tablas auxiliares separadas; las conversaciones, comunidades y reuniones internas de Wydovibe no se mezclan.
- El SDK es un Web Component único (`<wydovibe-chat>`) con botón circular fijo abajo a la derecha y pestañas que se muestran según los permisos.
- El SDK ofrece creación/unión/eliminación de comunidades, canales, revisión de solicitudes, gestión de miembros/roles, permisos de lectura/escritura por canal y reuniones de hasta seis participantes.
- El SDK conserva streams remotos aunque la cuadrícula de vídeo se renderice después de recibir una pista.
- El panel de Administración permite seleccionar permisos por módulo y restaurar solo los permisos mínimos al registrar un nuevo proyecto.
- El origen permitido acepta hasta cinco dominios exactos separados por coma. CORS y guards verifican la lista.
- El backend valida que `session:create` exista y que los permisos de escritura tengan sus permisos de lectura correspondientes.

## Seguridad y arquitectura

- El Client Secret solo se procesa en servidor, se guarda como hash SHA-256 y se compara mediante `timingSafeEqual`.
- Token de aplicación y token de usuario tienen tipos JWT distintos.
- Los guards comprueban que el proyecto esté activo, el origen permitido y los permisos actuales en BD.
- Cada consulta de los módulos integrados limita los resultados al `proyecto_id` y a la identidad del usuario externo.
- El anfitrión emite el token de sesión solo después de autenticar al usuario en su propia aplicación.
- La API REST no abre conexiones a las URLs externas registradas. Esas URLs son metadatos; el backend anfitrión llama a la API pública de Wydovibe.

## Verificaciones ejecutadas en esta entrega

- `node --check sdk/wydovibe-chat.js` terminó correctamente después de modificar el SDK.
- La sintaxis TypeScript se comprobó mediante el parser/transpilador disponible en el entorno para los 113 archivos del backend; no se reportaron diagnósticos sintácticos. Esto no sustituye una compilación Nest real.
- No se conectó esta entrega a una base de datos MySQL/MariaDB ni se ejecutó una prueba end-to-end entre dos dominios independientes.
- `prisma validate`, `prisma generate`, `nest build` y `astro build` deben ejecutarse en el entorno Windows del proyecto después de instalar dependencias con `npm ci`.
- No se considera comprobada la calidad de audio/vídeo ni la conectividad WebRTC en redes reales. Meet necesita TURN para conexiones fiables y se limita a seis participantes en malla.

## Pendientes para un despliegue público

1. Aplicar la migración de catorce tablas auxiliares de integración mediante `docs/SQL-INTEGRACION-UNIFICADA.sql`.
2. Ejecutar `npx prisma validate`, `npx prisma generate` y `npm run build` en backend.
3. Ejecutar `npm ci` y `npm run build` en frontend.
4. Probar dos proyectos anfitriones distintos y confirmar el aislamiento por proyecto.
5. Probar Chat, Comunidades, permisos por canal e invitaciones Meet entre usuarios externos.
6. Configurar HTTPS, CORS con dominios públicos y un servidor TURN con credenciales temporales.
7. El rate limiting distribuido de traducción está incluido; faltan limpieza programada de señales de Meet, monitorización, pruebas end-to-end con navegador y pruebas de carga antes de producción pública.

## Limitaciones de la primera versión

Meet usa señalización REST con polling y WebRTC en malla, no WebSocket ni SFU. La integración externa no sincroniza los módulos integrados con las cuentas y comunidades internas de Wydovibe. El SDK es un archivo JavaScript de distribución directa; aún no está publicado como paquete npm.


## Correcciones de la revisión de calidad y accesibilidad (diciembre de 2026)

- Traducción global limitada a interfaz; exclusión explícita de `data-user-content`, `data-private-content` y `data-no-translate`. Se eliminó la caché persistente de traducción y se limpia la clave heredada de `localStorage`.
- Los controladores de Contactos y Notificaciones reactivan botones en `finally`, también al cancelar diálogos. Las listas que se reconstruyen no requieren reactivar nodos que ya fueron retirados del DOM.
- Las solicitudes de contacto bloquean las filas de ambos usuarios en orden estable dentro de la transacción, y vuelven a comprobar la dirección directa e inversa para evitar solicitudes pendientes opuestas por concurrencia.
- Perfil comprueba en cliente la longitud y el patrón de nombre de usuario/nombre completo, muestra errores junto al campo y mantiene la validación backend existente.
- Modal de invitaciones de Meet utiliza `<dialog>.showModal()`/`close()`, foco modal nativo, Escape y devolución del foco al disparador correcto. La cámara y el micrófono actualizan su estado accesible cuando una pista termina y los errores multimedia están localizados al español.
- Búsquedas accesibles, `h1` de Contactos, semántica y navegación por teclado de pestañas, `aria-pressed` de filtros de notificaciones y eliminación de regiones `<main>` anidadas.
- Etiquetas de la barra lateral aumentadas a tamaños legibles y README del frontend específico de Wydovibe.
- Rate limiting de traducción trasladado de memoria del proceso a MySQL, compartido entre instancias. La dirección IP se representa mediante HMAC y se purgan filas antiguas gradualmente. La configuración de proxy es opt-in.
- Migración SQL para añadir (si faltan y los datos son válidos) las restricciones CHECK de mensajes y reportes y la tabla de rate limiting. La migración informa de los datos inválidos y no los elimina.
- Se añadieron pruebas automáticas frontend con el ejecutor nativo `node:test` para validación de perfil y exclusión de traducción privada.
- Se añadió una plantilla para aplicar SUS/SEQ con participantes reales. No se incluyen resultados experimentales ficticios.

## Verificaciones de esta corrección

- `cd Frontend && npm test`: 11 pruebas aprobadas.
- El parser/transpilador de TypeScript comprobó 163 unidades de código fuente y scripts extraídos de plantillas Astro sin diagnósticos sintácticos. Esta verificación no sustituye el chequeo de tipos ni los compiladores de Astro/Nest.
- No se pudo ejecutar `npm ci`, `astro build`, `nest build` ni `prisma validate` en este entorno porque no hay acceso al registro npm y la versión local de Node es inferior a la requerida por `Frontend/package.json` (`>=22.23.4`). Ejecutar esas verificaciones en el equipo de desarrollo con Node compatible después de `npm ci`.
- La migración `docs/SQL-CORRECCIONES-INTEGRIDAD.sql` debe ejecutarse una vez después de respaldar `chatmod`. Si hay reportes/mensajes históricos inválidos, el script informa el conteo y no instala la restricción correspondiente hasta corregirlos manualmente.
- No se conectó esta entrega a la base de datos productiva ni se realizaron pruebas de navegador en dominios reales.


## Motor local de traducción al quechua cusqueño

- Se retiró la integración con Google Cloud Translation y la variable `GOOGLE_TRANSLATE_API_KEY`.
- NestJS mantiene `POST /api/traduccion/quechua` y delega la traducción a un contenedor local Apertium protegido con `APERTIUM_SERVICE_TOKEN`.
- El modo lingüístico configurado es `spa-quz` (español → quechua cusqueño).
- Se añadió `compose.apertium.yaml` y el servicio HTTP interno en `services/apertium/`; el puerto se publica solo en loopback.
- El servicio rechaza lotes excesivos, valida el token y no escribe los textos traducidos en logs.
- La traducción global mantiene excluidos los elementos de usuario y privados. El idioma del documento en modo traducido se establece como `quz`.
- Pendiente de ejecutar `docker compose ... build` en el equipo de desarrollo y de revisar muestras con hablantes de quechua cusqueño. El par está en Apertium Nursery, por lo que no se da por validada la calidad lingüística ni la compilación del contenedor en este entorno.
