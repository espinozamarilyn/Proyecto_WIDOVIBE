# Informe de revisión y correcciones – Wydovibe

## Alcance

Revisión realizada sobre el ZIP `Proyecto_WIDOVIBE-colaboracion(1).zip`. Se trabajó sobre una copia aislada del código fuente. No se modificó la base de datos, no se creó ningún commit, no se realizó push ni se publicó un despliegue.

## Correcciones implementadas

### 1. Inicio de sesión y logotipo

- Se ajustó la composición de `AuthLayout.astro` para centrar la marca y el contenido de autenticación.
- Se añadieron versiones PNG con transparencia para los temas claro y oscuro.
- Se ajustaron tamaño, alineación y tratamiento visual del logotipo para integrarlo mejor con el fondo del formulario.

### 2. Traducción al quechua Cusco-Collao

- Se amplió el recorrido de la traducción global para observar contenido dinámico y más atributos accesibles, incluidos `aria-placeholder`, `aria-roledescription` y `data-label`.
- Se mantuvo la exclusión de mensajes, nombres, datos privados, contenido de usuario y campos de escritura para evitar traducir información personal o texto que el usuario está redactando.
- Los errores del endpoint ahora incluyen el estado HTTP y el diagnóstico recibido, para que un 503 no aparezca como un fallo genérico.
- Se mantuvo el catálogo local y el respaldo Apertium. Los elementos sin equivalencia fiable permanecen en español en lugar de presentar traducciones inventadas.
- Se actualizó `docs/TRADUCCION-QUECHUA.md` con instrucciones de configuración, diagnóstico del servicio, comprobación de salud y requisitos de seguridad.

**Limitación:** el ZIP no contiene secretos de entorno ni puede arrancar por sí solo el motor local. Para eliminar el 503 en el equipo de desarrollo deben estar configurados `JWT_SECRET` y `APERTIUM_SERVICE_TOKEN`, el token debe coincidir entre NestJS y el contenedor Apertium, el servicio debe responder en `http://127.0.0.1:2737/health` y debe existir la tabla `rate_limits_traduccion` en la base de datos `chatmod`. El catálogo incluye entradas pendientes de validación lingüística; no se certifica cobertura completa ni traducción profesional de todas las frases.

### 3. Módulo Meet

- Se modificó la obtención inicial de cámara y micrófono para intentar conseguir cada dispositivo de forma independiente cuando falla la solicitud conjunta.
- La sala puede abrirse aunque el navegador no conceda cámara o micrófono; los controles reflejan el estado parcial disponible.
- Se sincronizan los estados de multimedia cuando las pistas se activan o terminan.
- Se reforzaron las protecciones de estado al finalizar una reunión para evitar solicitudes duplicadas y se conserva la diferencia entre abandonar la sala y finalizarla para todos.
- Se incorporaron estados UX en la lista de contactos para invitaciones y en elementos principales de la pantalla Meet.
- Se reorganizó la distribución de controles para pantallas pequeñas y se conservaron botones de salida y de compartir pantalla.

**Validación pendiente:** probar con dos usuarios y dispositivos reales, permisos concedidos/denegados, desconexión/reconexión, cámara/micrófono y finalización por el anfitrión. La prueba automatizada no reemplaza una prueba audiovisual real.

### 4. Estados UX

- Se incorporó `Frontend/src/services/ux-state.service.ts`, con cinco estados: `loading`, `error`, `ideal`, `empty` y `partial`.
- El servicio mantiene la estructura de la pantalla y permite conservar contenido previo en el estado parcial.
- Incluye anuncios accesibles, acción de reintento y soporte para listas y tablas.
- Se integró en pantallas clave de Meet y Administración, incluyendo indicadores, invitaciones y trazabilidad.
- Se añadieron estilos compatibles con los temas claro y oscuro y con movimiento reducido.

### 5. Administración

- Se eliminó el bloque visual y la lógica de renderizado de “Actividad por día” del resumen.
- Se reorganizó “Actividad y trazabilidad” con encabezado, resumen de registros, anchos definidos y cabecera fija en escritorio.
- En móvil, cada registro se presenta como tarjeta con etiquetas por campo para evitar una tabla horizontal difícil de leer.
- Se añadieron estados de carga, error, vacío y parcial a la consulta de actividad.
- Los datos dinámicos se mantienen protegidos de la traducción automática, mientras que las etiquetas de presentación permanecen traducibles.

## Pruebas ejecutadas

- Frontend: `npm test`.
- Resultado: **39 pruebas aprobadas, 0 fallidas**.
- Los contratos automatizados cubren traducción, privacidad, navegación desde notificaciones, idempotencia de mensajes, notas de voz, permisos Meet, accesibilidad, componentes PWA y observaciones de interfaz.

## Validaciones no ejecutadas en este entorno

- No se ejecutó `astro build` ni el build de NestJS: la copia de revisión se mantuvo sin `node_modules`, y el Node disponible fue `v22.16.0`, inferior al mínimo declarado por el frontend (`>=22.23.4`).
- No se ejecutó Apertium ni se validó la configuración local del archivo `.env` del usuario.
- No se ejecutó SQL ni se modificó la base de datos.
- No se realizó una prueba real de cámara, micrófono, red entre dos participantes ni auditoría manual WCAG completa.

## Archivos y seguridad

El paquete de entrega excluye `.git`, `node_modules`, `dist`, archivos `.env`, cargas de usuario en `backend/uploads`, registros, cachés y artefactos temporales. Se conserva la plantilla no secreta `services/apertium/.env.example`.

## Siguientes pasos en el equipo local

1. Extraer la copia corregida en una carpeta separada y conservar el proyecto original como respaldo.
2. Configurar Apertium siguiendo `docs/TRADUCCION-QUECHUA.md`, sin compartir los secretos.
3. Confirmar la tabla `rate_limits_traduccion` en `chatmod`.
4. Usar la versión de Node compatible con el `engines` del frontend y ejecutar instalación limpia, pruebas y compilaciones.
5. Probar Meet con dos cuentas y dispositivos reales, y revisar los tres tamaños responsive de la guía.
