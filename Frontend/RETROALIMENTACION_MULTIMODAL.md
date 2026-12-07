# Retroalimentación multimodal de ChatMod

La aplicación usa un único servicio en `src/services/multimodal-feedback.service.ts` para reproducir las cuatro firmas sonoras y sus patrones hápticos. Las preferencias de sonido y vibración se guardan en `localStorage` con las claves `chatmod_sonido` y `chatmod_vibracion`.

## Firmas

| Estado | Firma sonora | Vibración |
| --- | --- | --- |
| Éxito | Tres tonos ascendentes (523, 659 y 784 Hz) | `[40, 40, 40]` |
| Error | Tres tonos graves/disonantes (440, 311 y 220 Hz) | `[100, 50, 100, 50, 100]` |
| Cancelación | Dos tonos descendentes (660 y 440 Hz) | `[70]` |
| Progreso | Dos pulsos cortos (600 y 800 Hz), repetidos mientras se procesa | `[25]` |

## Dónde se activa

- **Autenticación:** envío de inicio de sesión y registro; validación de contraseñas distintas.
- **Contactos:** búsqueda, actualización, envío, aceptación, rechazo y eliminación de contactos. Cerrar la confirmación de eliminación produce cancelación.
- **Chats:** abrir una conversación, enviar mensajes, recibir mensajes de otra persona y errores de carga/envío.
- **Controles locales:** botones no asíncronos como pestañas y cambio de tema reproducen éxito.
- **Prueba multimodal:** `/prueba-multimodal/` permite probar individualmente las cuatro firmas y guardar las preferencias de sonido y vibración.

## Evitar duplicados

Las operaciones asíncronas se envuelven en `multimodalFeedback.ejecutar(...)`. Los servicios REST y Socket.IO solamente manejan datos; no reproducen sonidos. Esto evita que una misma acción emita progreso/éxito desde más de una capa. Los botones que administran su propio ciclo usan `data-feedback-managed="true"` para excluirse del sonido automático de los botones locales.

## Limitaciones del navegador

El navegador puede exigir una interacción del usuario antes de permitir audio. Por eso, el primer sonido se inicializa desde la acción que el usuario pulsa. La vibración depende de que el dispositivo y el navegador implementen `navigator.vibrate`; en equipos incompatibles seguirá funcionando el sonido.
