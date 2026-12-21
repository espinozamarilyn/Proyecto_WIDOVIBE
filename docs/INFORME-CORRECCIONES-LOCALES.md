# Informe de revisión y correcciones — Wydovibe

**Versión de trabajo:** correcciones locales complementarias sobre `Wydovibe_corregido_local.zip`.

**Alcance:** cambios de código y pruebas estáticas/automatizadas sobre el código fuente. No se modificó la base de datos, no se ejecutaron migraciones, no se hizo commit, push ni despliegue. Este paquete no contiene secretos ni archivos `.env`.

## 1. Cambios incorporados en esta ronda

### Contactos, solicitudes y búsqueda
- Corregido un error de renderizado de contactos: la plantilla utilizaba la variable `solicitud` donde debía utilizar `contacto`, lo que podía impedir mostrar los contactos.
- Las solicitudes recibidas ahora exponen `data-solicitud-id` y reciben foco al abrir una notificación con `solicitudId`.
- La búsqueda distingue el estado inicial, la espera de una búsqueda y el resultado realmente vacío; el mensaje de “sin resultados” aparece después de una búsqueda ejecutada.

### Notificaciones y comunidades
- Las notificaciones `solicitud_comunidad` abren la comunidad y solicitan mostrar directamente el panel de solicitudes para administradores.
- El formulario de acceso mediante ID se orienta a comunidades privadas; las públicas mantienen la acción directa de unirse desde Explorar.
- Se conserva el borrador de mensajes de canal por usuario y canal.

### Conexión, reintentos e idempotencia
- Los sockets de chat y canales mantienen reconexión automática con espera acotada y variación aleatoria.
- Los mensajes de texto pendientes en chats y canales se reintentan al recuperar la conexión reutilizando la misma clave de idempotencia.
- En canales se persisten claves de reintento de texto por usuario/canal con límite de cantidad y antigüedad; los archivos no se escriben como si fueran texto persistido.
- El backend comprueba que una clave de idempotencia no se reutilice con otro contenido/conversación/canal. En conflictos simultáneos de índice único (`P2002`) devuelve el mensaje original solo cuando coincide exactamente con la operación original.
- Cuando un archivo o nota de voz no logra enviarse, la interfaz informa que permanece disponible solo en la pestaña actual y que no debe cerrarse ni recargarse antes de reintentar. No se presenta como texto guardado.

### Notas de voz
- El control está identificado como grabación de nota de voz y separado del dictado global.
- Se gestiona el evento de error de `MediaRecorder`, los fallos de permiso de micrófono, la cancelación y la liberación de pistas de audio al salir/ocultar la página.

### Presentación y accesibilidad
- Se mantienen los ajustes previos de contraste forzado, foco visible, objetivos táctiles, diccionario que se adapta al `visualViewport`, diálogos responsivos, tooltips externos al control y prevención de desbordamiento en encabezados/contenidos.
- Login y registro comparten `BrandLogo`; el componente usa los archivos de logo para tema claro/oscuro y un fallback si las imágenes no cargan.
- Los formularios mantienen etiquetas, restricciones y mensajes de error en español; la revisión de lector de pantalla requiere prueba manual con tecnología asistiva.

## 2. Estado de las 28 observaciones

| N.º | Observación | Estado del código / validación |
|---:|---|---|
| 1 | Recuperación de contraseña | Implementados solicitud, token temporal y restablecimiento. Pendiente confirmar envío Gmail real: el último intento reportado a Apps Script respondió `HTTP 200, unauthorized`; hay que comparar la huella del secreto en ambos lados y recibir un correo real. |
| 2 | Traducción al quechua Cusco-Collao | Se conserva catálogo y motor Apertium; las entradas no verificadas no se tratan como equivalencias confirmadas. Pendiente revisión lingüística completa por hablantes competentes. |
| 3 | Notificaciones | Código para abrir chats, solicitudes de contacto/reportes y panel de solicitudes de comunidad. Pendiente validar cada tipo con datos reales. |
| 4 | Conexión y reconexión | Reintento de texto y claves idempotentes en chat/canales incorporados. Pendiente prueba con desconexión real, recarga y dos usuarios. Archivos no quedan persistidos en cola offline; se avisa al usuario. |
| 5 | Notas de voz | Manejo de cancelación, errores y permisos implementado en código. Pendiente probar micrófono y reproducción en navegadores/dispositivos reales. |
| 6 | Solicitudes de comunidad | Flujo público/privado y panel de solicitudes conectado. Pendiente probar estados pendiente, aprobada, rechazada y acceso con cuentas distintas. |
| 7 | Búsquedas | Contactos distingue inicio, búsqueda y ausencia real de resultados. Pendiente probar también búsquedas de chats/comunidades con datos reales. |
| 8 | Alto contraste | Reglas de contraste forzado y ajustes de tema existentes. Pendiente auditoría visual manual clara/oscura/forced-colors. |
| 9 | Diccionario | Ajuste al `visualViewport` y desplazamiento del foco implementados. Pendiente validar con teclado virtual en móvil. |
| 10 | Atajos de teclado | Implementación existente evita disparar atajos mientras se escribe (salvo el atajo intencional de dictado). Pendiente probar el diálogo en móvil y desktop. |
| 11 | Lectores de pantalla | Hay etiquetas, roles y estados accesibles en componentes revisados. Pendiente prueba NVDA/VoiceOver u otro lector real. |
| 12 | Objetivos táctiles | Mejoras de tamaño y separación incorporadas en componentes revisados. Pendiente prueba táctil real. |
| 13 | Modales | Reglas de altura, desplazamiento, foco y acciones responsivas incorporadas. Pendiente inspección manual de cada modal y superposición con notificaciones. |
| 14 | Contraste | Colores secundarios, tema oscuro y forced-colors tienen reglas específicas. Pendiente medir y validar todos los estados de todos los módulos. |
| 15 | Perfil | Maquetación responsive y envío de cambios al servicio de perfil existentes. Pendiente comprobar guardado y persistencia real al volver a iniciar sesión. |
| 16 | Comunidades | Se añadieron reglas de ajuste de contenido y se corrigieron acciones público/privado. Pendiente inspección visual en anchos pequeños. |
| 17 | Herramientas: nombres | Los labels tienen reglas para conservar palabras y tamaños en móvil. Pendiente revisar visualmente todos los nombres en pantallas reales. |
| 18 | Herramientas: tooltips | Tooltips se posicionan fuera del control, no capturan clics y se adaptan a móvil/forced-colors. Pendiente revisión visual. |
| 19 | Login y Registro | Uso compartido del logo claro/oscuro con fallback y contenedor responsive. Pendiente inspección en tema claro/oscuro y tamaños reales. |
| 20 | Formularios | Etiquetas, restricciones y errores en español están presentes en los formularios revisados. Pendiente recorrer errores y ayudas mientras se escribe en cada formulario. |
| 21 | Meet | Controles táctiles y diálogo mejorados; el código separa salir de finalizar para todos. Pendiente prueba móvil y llamada real con dos participantes. TURN puede ser necesario en redes restrictivas. |
| 22 | Contactos | Corregido el identificador usado al renderizar contactos; estados y anclas de solicitudes ajustados. Pendiente validación visual/funcional con cuentas reales. |

## 3. Revisión de las seis funciones adicionales

| Función | Resultado de código | Prueba pendiente |
|---|---|---|
| Meet: «Salir» vs «Finalizar para todos» | Son acciones distintas; finalizar está restringido al anfitrión. | Probar como anfitrión e invitado con dos dispositivos. |
| Comunidades: solicitar acceso/unirse | El formulario por ID y la acción de comunidades públicas tienen flujos separados. | Confirmar las operaciones en backend con comunidad pública y privada. |
| Mensajes: dictado/grabación | Grabación identificada como nota de voz; dictado se mantiene como herramienta separada. | Probar micrófono, cancelar, fallos y reproducción. |
| Búsqueda: botones de limpieza | Se comprobó que no se introdujo un botón duplicado para limpiar la búsqueda de chats. | Revisar visualmente las búsquedas de cada módulo. |
| Perfil/configuración: persistencia | Los formularios llaman a los servicios del backend para actualizar los datos. | Modificar, cerrar sesión, volver a entrar y confirmar persistencia. |
| Reportes: no interferir con chat | El formulario de reporte es asíncrono y espera respuesta antes de cerrar el diálogo. | Enviar un reporte real y comprobar que el chat continúa operativo. |

## 4. Validaciones ejecutadas en este entorno

- Pruebas frontend: **39 aprobadas, 0 fallidas** (`npm test`). Incluye 28 pruebas existentes y 11 pruebas nuevas de regresión/contratos estáticos.
- Sintaxis TypeScript/JavaScript en fuentes frontend/backend y scripts de páginas Astro: **171 unidades revisadas, 0 errores de sintaxis** mediante `transpileModule`.
- `service-worker.js`: `node --check` correcto.
- `manifest.webmanifest`: JSON válido.
- Se verificó la presencia de favicon, iconos PWA 192/512, maskable, Apple touch icon y logos claro/oscuro.

## 5. Validaciones bloqueadas o que requieren el entorno real

- **Build Astro:** no pudo completarse aquí. Este entorno tiene Node `22.16.0`, pero el frontend declara `>=22.23.4`; `npm ci` se agotó por tiempo dos veces y la instalación quedó incompleta (`astro: not found`). No es un error atribuido al código. El equipo local del proyecto reportó Node `24.15.0`, compatible para ejecutar la instalación/compilación.
- **Build NestJS:** no ejecutado en este paquete porque no incluye `backend/node_modules`; requiere instalar dependencias en el equipo local.
- **Correo:** no hay confirmación de entrega a una bandeja real. El último error de envío compartido fue `unauthorized` desde Apps Script. No se incorporan secretos ni se modifica `.env`.
- No se han probado con navegadores/dispositivos reales: llamadas Meet/audio/video/TURN, notas de voz, lectores de pantalla, teclado virtual, instalación PWA, escenarios multiusuario, ni desconexión real de red.
- El catálogo de quechua no puede certificarse lingüísticamente sin revisión por hablantes de la variante Cusco-Collao.

## 6. Recomendaciones al aplicar el ZIP

1. Detener los servidores de desarrollo antes de copiar archivos y hacer una copia de respaldo de la carpeta local.
2. Extraer este ZIP en una carpeta aparte y revisar/combinar sus carpetas `Frontend` y `backend` con el proyecto local. No borrar ni sustituir `.env`, `backend/.env` ni credenciales locales.
3. En `Frontend`, con Node `24.15.0`, ejecutar `npm ci`, `npm test` y `npm run build`.
4. En `backend`, ejecutar `npm ci`, `npx prisma generate` y `npm run build` utilizando la configuración local existente. No ejecutar migraciones: este paquete no requiere cambios de esquema SQL.
5. Confirmar la coincidencia de la huella del secreto de Apps Script/backend y probar el correo real; después hacer pruebas funcionales con dos cuentas y dos dispositivos.

**Este informe no certifica el cierre total de todas las observaciones.** Documenta correcciones de código verificables y deja explícitas las pruebas que dependen del navegador, dispositivos, datos reales, Gmail o revisión lingüística.
