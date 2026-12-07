# ChatMod Meet

Meet es una ampliación funcional solicitada a partir de las dos pantallas de referencia. No aparece como RF independiente en la matriz original; se implementa respetando sus reglas existentes de autenticación, privacidad, bloqueo, retroalimentación, accesibilidad y resiliencia.

Meet agrega salas de reunión con audio/video WebRTC P2P, invitaciones a contactos aceptados, enlace privado de acceso, controles de micrófono/cámara y uso compartido de pantalla.

## Preparar la base de datos

El modelo nuevo se encuentra en `prisma/schema.prisma`.

En desarrollo, desde `backend`:

```powershell
npx prisma generate
npx prisma db push
npm run build
npm run start:dev
```

Las tablas `reuniones` y `reuniones_participantes` están definidas en `prisma/schema.prisma`. Este repositorio no distribuye scripts SQL: cuando necesites cambios manuales de base de datos, utiliza el SQL entregado por separado en la conversación. No ejecutes `prisma db push` sobre una base con datos sin antes realizar una copia de seguridad y revisar el cambio propuesto.

## Frontend

Desde `Frontend`:

```powershell
npm install
npm run build
npm run dev
```

La variable `PUBLIC_API_URL` debe apuntar a la API, normalmente `http://localhost:3013/api`.

## WebRTC y conectividad

La señalización autenticada se realiza mediante Socket.IO en el namespace `/meet`. El audio/video es P2P con `RTCPeerConnection`; no se envían flujos multimedia al backend.

- `PUBLIC_STUN_URL` es opcional. Si no se define, se usa `stun:stun.l.google.com:19302` para pruebas.
- Para conexiones fiables entre redes con NAT/firewalls se debe configurar un servidor TURN y definir `PUBLIC_TURN_URL`, `PUBLIC_TURN_USERNAME` y `PUBLIC_TURN_CREDENTIAL` en el entorno de compilación del frontend.
- Las credenciales TURN expuestas al navegador deben ser temporales y de alcance limitado. No reutilices credenciales administrativas.
- `getUserMedia` y `getDisplayMedia` requieren un contexto seguro (HTTPS o localhost) y permiso explícito del usuario.

La implementación actual utiliza malla P2P con negociación perfecta y reconstrucción de conexiones al reconectar Socket.IO. Es apropiada para reuniones pequeñas; no equivale a una arquitectura SFU ni garantiza escalado a cientos de participantes. Para producción con grupos grandes se recomienda un SFU (por ejemplo, infraestructura WebRTC especializada) y TURN administrado.

## Rutas y eventos

- `/app/meet/`: crear sala, buscar contactos, invitar y copiar enlace.
- `/app/meet/sala/?codigo=...`: entrar a una sala mediante su código, controlar dispositivos, compartir pantalla, invitar, salir o finalizar para todos.
- API REST: `/api/meet/*` (todas las rutas requieren JWT).
- Socket.IO: namespace `/meet`, autenticado con el JWT existente.

Los códigos de sala se generan de forma aleatoria y no secuencial. Cualquier persona que disponga del enlace puede intentar unirse tras autenticarse; comparte el enlace solo con las personas previstas. El anfitrión puede finalizar la sala para todos.

## Prueba funcional recomendada

1. Inicia el backend y el frontend, y comprueba que la base de datos ya tenga las dos tablas de Meet.
2. Inicia sesión con dos usuarios que sean contactos aceptados y que no estén bloqueados entre sí.
3. Desde la cuenta A crea una reunión, selecciona a B y pulsa **Iniciar reunión**.
4. Desde la cuenta B abre la invitación o pega el enlace después de iniciar sesión.
5. Acepta los permisos de cámara y micrófono en ambos navegadores y prueba silenciar, apagar la cámara y compartir pantalla.
6. Comprueba que los participantes aparecen y desaparecen al entrar/salir; prueba también una desconexión de red y la reconexión.
7. Desde el anfitrión finaliza la reunión para todos y verifica que la otra cuenta vuelva a Meet.

La captura local de cámara/micrófono necesita HTTPS o `localhost`. El comportamiento WebRTC entre redes distintas debe verificarse con un servidor TURN real; STUN por sí solo no garantiza conectividad a través de todos los NAT/firewalls.
