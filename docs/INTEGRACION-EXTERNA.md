# Integración unificada de Wydovibe: Chat, Comunidades y Meet

Wydovibe expone **una API REST**, un mecanismo de autenticación para proyectos externos y un único SDK web. Una aplicación anfitriona registra sus credenciales una vez y puede habilitar los módulos Chat, Comunidades y Meet según los permisos concedidos.

La integración no obliga a la aplicación anfitriona a utilizar Astro, React, Angular, Vue ni una tecnología concreta. El backend anfitrión solo necesita realizar peticiones HTTPS y el frontend puede insertar el Web Component incluido en `sdk/wydovibe-chat.js`.

## 1. Arquitectura y responsabilidades

- **Wydovibe API**: autentica proyectos y usuarios externos, aplica permisos, sirve los tres módulos y almacena sus datos.
- **Backend anfitrión**: conserva el `Client Secret`, autentica a sus usuarios y solicita tokens de sesión de usuario a Wydovibe.
- **Frontend anfitrión**: inserta el único SDK flotante y le entrega el token temporal del usuario autenticado.
- **Base de datos Wydovibe**: mantiene los datos integrados separados por `proyecto_id`; no necesita acceso a la base de datos del anfitrión.

Cada identidad se identifica mediante `(proyecto_id, usuario_externo_id)`. Dos proyectos pueden tener usuarios con el mismo ID local sin compartir conversaciones, comunidades ni reuniones.

Los módulos integrados mantienen datos aislados de los módulos internos de la plataforma Wydovibe. No se sincronizan automáticamente los contactos, comunidades, reuniones ni usuarios internos.

## 2. Preparar la base de datos

La migración principal de Wydovibe ya crea `proyectos_integrados`. La integración unificada utiliza estas tablas auxiliares:

- `proyectos_integrados_permisos`
- `integraciones_usuarios`
- `integraciones_conversaciones`
- `integraciones_mensajes`
- `integraciones_participantes_conversacion`

La ampliación unificada añade nueve tablas para Comunidades, canales, permisos, mensajes de canal, reuniones, participantes y señalización WebRTC. En conjunto son catorce tablas auxiliares; la tabla de participantes de chat se añadió para conversaciones individuales y grupales:

- `integraciones_comunidades`
- `integraciones_miembros_comunidad`
- `integraciones_solicitudes_comunidad`
- `integraciones_canales`
- `integraciones_permisos_canal`
- `integraciones_mensajes_canal`
- `integraciones_reuniones`
- `integraciones_reuniones_participantes`
- `integraciones_meet_senales`

Antes de aplicar la migración, realiza una copia de seguridad. El esquema completo de integración consta de catorce tablas auxiliares. Ejecuta `docs/SQL-INTEGRACION-UNIFICADA.sql`: crea las tablas que falten, añade `tipo` a conversaciones de una instalación anterior y registra a los titulares de conversaciones existentes como participantes. Se puede volver a ejecutar sin duplicar las estructuras ni los permisos. No trunques las tablas existentes.

Después de actualizar el código ejecuta `npx prisma validate` y `npx prisma generate` desde `backend`.

## 3. Registrar el proyecto en Wydovibe

Entra con una cuenta administradora y abre **Administración → Integraciones → Registrar proyecto**.

Campos:

- **Nombre**: nombre identificable de la aplicación anfitriona.
- **URL base de API externa**: dirección del backend anfitrión. Se conserva como metadato administrativo; el SDK no la utiliza para conectarse.
- **URL WebSocket externa**: campo reservado de metadatos; la v1 unificada no lo utiliza.
- **Origen(es) permitido(s)**: uno a cinco orígenes frontend separados por coma, sin rutas. Ejemplo: `https://campus.empresa.com,https://www.campus.empresa.com`.
- **Adaptador declarado**: campo informativo. La persistencia de la integración v1 permanece en la base de datos Wydovibe.

Wydovibe genera `Client ID` y `Client Secret`. El secreto se muestra una sola vez; el servidor conserva su hash. Guarda el valor en un gestor de secretos o en variables privadas del backend anfitrión. Si se pierde, rota el secreto y actualiza la configuración del servidor externo.

### Permisos

| Permiso | Función |
|---|---|
| `session:create` | Obligatorio: permite que el backend anfitrión emita una sesión para el usuario ya autenticado. |
| `profile:read` | Permite consultar el perfil externo en `/me`. |
| `chat:read` | Buscar usuarios registrados dentro del mismo proyecto y leer las conversaciones en las que participa el usuario. |
| `chat:write` | Crear chats individuales, grupos de hasta 50 participantes y enviar mensajes. Requiere `chat:read`. |
| `chat:reply` | Permite al backend anfitrión consultar su bandeja de soporte y responder como aplicación. |
| `community:read` | Consultar comunidades, miembros, canales y mensajes. |
| `community:write` | Crear/unirse/salir de comunidades, crear canales, moderar solicitudes y enviar mensajes. Requiere `community:read`. |
| `meet:read` | Consultar reuniones y participantes. |
| `meet:write` | Crear, invitar, unirse, salir y finalizar reuniones. Requiere `meet:read`. |

`session:create` es obligatorio para cualquier proyecto conectado al widget. Para habilitar los tres módulos, concede `session:create`, `chat:read`, `chat:write`, `community:read`, `community:write`, `meet:read` y `meet:write`. Añade `chat:reply` si la aplicación anfitriona tendrá su propia bandeja de soporte.

Los permisos se comprueban contra la base de datos en cada petición. Si un administrador retira un permiso o desactiva un proyecto, la autorización se actualiza sin esperar a que caduque el token.

## 4. Backend anfitrión: solicitar tokens y sesiones

Variables privadas del servidor anfitrión:

```env
WYDO_API_BASE=https://api.wydovibe.com/api
WYDO_CLIENT_ID=valor_entregado_por_wydovibe
WYDO_CLIENT_SECRET=secreto_entregado_por_wydovibe
```

En desarrollo, `WYDO_API_BASE` puede ser `http://localhost:3013/api`. En producción usa HTTPS.

El backend anfitrión hace dos pasos:

1. Llama `POST /integraciones/v1/token` con `Client ID` y `Client Secret`; recibe un token de aplicación de 10 minutos.
2. Llama `POST /integraciones/v1/session` con ese token y los datos del usuario autenticado; recibe `sessionToken`, válido por una hora.

Ejemplo de ruta Express. Sustituye `requireLogin` por el middleware real del sistema anfitrión. `req.user.id` debe ser un identificador estable y único dentro de ese proyecto:

```js
const express = require('express');
const router = express.Router();
const { requireLogin } = require('./middlewares/auth');

const WYDO_API = (process.env.WYDO_API_BASE || 'http://localhost:3013/api').replace(/\/$/, '');
let clientTokenCache = null;

async function obtenerTokenCliente() {
  if (clientTokenCache && clientTokenCache.expira > Date.now() + 60_000) {
    return clientTokenCache.token;
  }
  const response = await fetch(`${WYDO_API}/integraciones/v1/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: process.env.WYDO_CLIENT_ID,
      clientSecret: process.env.WYDO_CLIENT_SECRET,
    }),
  });
  if (!response.ok) throw new Error('No se pudo autenticar el backend con Wydovibe.');
  const data = await response.json();
  clientTokenCache = { token: data.accessToken, expira: Date.now() + data.expiresIn * 1000 };
  return clientTokenCache.token;
}

async function llamadaWydovibe(ruta, opciones = {}) {
  const token = await obtenerTokenCliente();
  const response = await fetch(`${WYDO_API}/integraciones/v1${ruta}`, {
    ...opciones,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(opciones.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Wydovibe rechazó la solicitud.');
  return data;
}

// Esta ruta debe estar protegida por la autenticación real del anfitrión.
router.post('/wydovibe/session', requireLogin, async (req, res, next) => {
  try {
    const data = await llamadaWydovibe('/session', {
      method: 'POST',
      body: JSON.stringify({
        usuarioExternoId: String(req.user.id),
        nombre: req.user.nombre,
        correo: req.user.correo,
        fotoUrl: req.user.fotoUrl || undefined,
      }),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json(data);
  } catch (error) { next(error); }
});

module.exports = router;
```

No pongas `Client Secret` en Astro, React, Angular, Vue, atributos HTML ni variables públicas `PUBLIC_*`. La ruta `/wydovibe/session` debe exigir sesión válida del anfitrión y protegerse contra CSRF cuando la autenticación utilice cookies.

## 5. Frontend anfitrión: insertar el único SDK

Copia `sdk/wydovibe-chat.js` a la carpeta pública de la aplicación anfitriona, por ejemplo `public/vendor/wydovibe-chat.js`.

En el layout autenticado o en la página en la que debe aparecer el acceso flotante:

```html
<script type="module" src="/vendor/wydovibe-chat.js"></script>

<wydovibe-chat
  id="wydovibe-widget"
  api-base="https://api.wydovibe.com/api">
</wydovibe-chat>

<script type="module">
  const widget = document.querySelector('#wydovibe-widget');

  async function cargarSesionWydovibe() {
    const response = await fetch('/api/wydovibe/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!response.ok) throw new Error('No se pudo iniciar la sesión de Wydovibe.');
    const data = await response.json();
    widget.setAttribute('session-token', data.sessionToken);
  }

  widget.addEventListener('wydovibe-session-expired', () => {
    void cargarSesionWydovibe().catch((error) => console.error(error));
  });

  await cargarSesionWydovibe();
</script>
```

El componente muestra un botón circular fijo en la esquina inferior derecha. Al abrirlo, presenta únicamente las pestañas habilitadas para el proyecto: **Chat**, **Comunidades** y **Meet**. El componente usa Shadow DOM para aislar sus estilos del CSS anfitrión.

La aplicación externa entrega al navegador solo un token temporal de usuario. El SDK consulta `/capabilities` y usa los endpoints de los módulos autorizados. Cuando la API devuelve 401, emite `wydovibe-session-expired`; el frontend anfitrión pide otra sesión a su backend y actualiza el atributo `session-token`.

Opcionalmente se puede indicar `ice-servers` con la configuración ICE que el proyecto anfitrión entrega al cliente:

```html
<wydovibe-chat
  api-base="https://api.wydovibe.com/api"
  ice-servers='[{"urls":"stun:stun.example.net:3478"}]'>
</wydovibe-chat>
```

No incrustes credenciales TURN permanentes en el HTML. En producción utiliza credenciales TURN temporales generadas por un servicio de confianza.

## 6. Endpoints unificados

Todas las rutas usan el mismo prefijo: `/api/integraciones/v1`.

### Autenticación y capacidades

| Método | Ruta | Token | Función |
|---|---|---|---|
| POST | `/token` | Client ID + Client Secret | Token de aplicación (10 min). |
| POST | `/session` | Token de aplicación + `session:create` | Crea/actualiza identidad externa y devuelve token de usuario (1 h). |
| GET | `/capabilities` | Token de usuario | Devuelve permisos y módulos habilitados. |
| GET | `/me` | Token de usuario + `profile:read` | Consulta la identidad integrada. |

### Chat

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/users?search=ana` | `chat:read` | Buscar identidades que ya iniciaron sesión en el mismo proyecto (mínimo 2 caracteres). |
| GET | `/conversations` | `chat:read` |
| POST | `/conversations` | `chat:write` | Crear conversación de soporte o chat individual/grupal. Para chats entre usuarios incluye `participantesUsuarioExternoIds` (1 a 49 IDs externos). |
| GET | `/conversations/:id/messages` | `chat:read` |
| POST | `/conversations/:id/messages` | `chat:write` |
| GET | `/support/conversations` | Token de aplicación + `chat:reply` |
| GET | `/support/conversations/:id/messages` | Token de aplicación + `chat:reply` |
| POST | `/conversations/:id/replies` | Token de aplicación + `chat:reply` |
| PATCH | `/support/conversations/:id/status` | Token de aplicación + `chat:reply` |

El chat de usuario permite conversaciones individuales y grupales entre identidades registradas en la misma aplicación anfitriona. Cada usuario debe haber solicitado al menos una sesión de Wydovibe para aparecer en el directorio del proyecto. La conversación sin participantes adicionales es una conversación de soporte; solo ese tipo aparece en la bandeja `chat:reply`. Las rutas de soporte son servidor a servidor. No expongas el token de aplicación en el navegador; crea rutas proxy privadas en el backend anfitrión y comprueba allí el rol de agente.

### Comunidades y canales

| Método | Ruta | Función |
|---|---|---|
| GET / POST | `/communities` | Listar comunidades visibles / crear comunidad. |
| GET / DELETE | `/communities/:id` | Consultar / eliminar (solo propietario). |
| POST | `/communities/:id/join` | Unirse a pública o solicitar acceso a privada. |
| POST | `/communities/:id/leave` | Salir de una comunidad. |
| GET / POST | `/communities/:id/channels` | Listar / crear canales (creación para propietario/administrador). |
| GET | `/communities/:id/members` | Consultar miembros y roles. |
| PATCH | `/communities/:id/members/:externalUserId/role` | El propietario asigna o retira el rol de administrador. |
| GET | `/communities/:id/requests` | Listar solicitudes pendientes para administradores. |
| PATCH | `/communities/:id/requests/:requestId` | Aceptar o rechazar solicitud. |
| GET / POST | `/channels/:id/messages` | Leer / enviar mensajes respetando permisos del canal. |
| GET / PATCH | `/channels/:id/permissions` | Consultar / modificar permisos por rol. |

Los roles y permisos de canales se verifican en el backend; ocultar un botón en el SDK no sustituye la autorización del servidor.

### Meet

| Método | Ruta | Función |
|---|---|---|
| GET / POST | `/meetings` | Listar / crear reuniones. |
| GET | `/meetings/:codigo` | Consultar detalle y participantes. |
| POST | `/meetings/:codigo/invite` | Invitar hasta 20 identidades externas ya registradas; solo anfitrión. |
| POST | `/meetings/:codigo/join` | Unirse a una reunión permitida. |
| POST | `/meetings/:codigo/heartbeat` | Mantener la participación activa. |
| POST | `/meetings/:codigo/leave` | Salir. |
| POST | `/meetings/:codigo/end` | Finalizar; solo anfitrión. |
| GET / POST | `/meetings/:codigo/signals` | Recibir / enviar señalización WebRTC. |

El código de la reunión puede compartirse con otros usuarios del mismo proyecto. Si la sala no admite acceso por enlace, el anfitrión debe invitarlos previamente mediante sus identificadores externos estables.

## 7. Seguridad, aislamiento y CORS

- Los tokens de aplicación y usuario tienen tipos JWT distintos y vencimientos diferentes.
- Los permisos de cada petición se cruzan con los permisos actuales del proyecto.
- El proyecto debe estar activo y el origen del navegador debe estar en la lista permitida.
- Se admiten hasta cinco orígenes exactos por proyecto, separados por coma. No se aceptan comodines `*`.
- Los servicios filtran por `proyecto_id` y por la identidad externa autenticada.
- El `Client Secret` solo se utiliza en el backend anfitrión.
- Usa HTTPS en todos los dominios públicos; el navegador requiere contexto seguro para micrófono y cámara.
- Para despliegues con cookies, protege el endpoint anfitrión que devuelve `sessionToken` contra CSRF.

El registro administrativo valida las URLs y los orígenes; no realiza peticiones a la API remota registrada. Las URL del backend anfitrión y WebSocket anfitrión son metadatos, no destinos de llamadas realizadas por Wydovibe. Esto evita convertir la pantalla de administración en un vector SSRF.

## 8. Alcance y límites de la primera versión unificada

- **Chat**: conversaciones individuales y grupales entre usuarios del mismo proyecto anfitrión, además de conversaciones de soporte con la aplicación anfitriona. Cada usuario debe haber solicitado al menos una sesión para aparecer en el directorio de búsqueda. La bandeja de soporte servidor a servidor solo incluye conversaciones de tipo `soporte`.
- **Comunidades**: comunidades, solicitudes, miembros, canales, mensajes y permisos por rol en tablas separadas del sistema interno.
- **Meet**: creación de reuniones, invitaciones, ingreso por código, lista de participantes, heartbeat y señalización mediante endpoints REST con consulta periódica. Audio y vídeo se transportan punto a punto con WebRTC en malla. El límite configurado es de seis participantes por reunión.
- **WebSocket**: el campo `urlWebsocket` se conserva como metadato, pero el SDK integrado no lo usa en esta versión.
- **TURN**: STUN público ayuda en escenarios básicos, pero no garantiza conexiones detrás de NAT simétrico, firewalls corporativos o redes restrictivas. Configura un servidor TURN con credenciales efímeras y prueba conectividad real antes de producción.
- **Escalabilidad Meet**: WebRTC en malla aumenta el uso de ancho de banda por participante. Para reuniones grandes se recomienda migrar a un SFU (por ejemplo, mediasoup, LiveKit o Jitsi) y no ampliar simplemente el límite de participantes.
- **Operación**: antes de ofrecer la API públicamente añade rate limiting distribuido, métricas, limpieza periódica de señales antiguas, alertas, pruebas de carga y pruebas automatizadas de aislamiento entre proyectos.

La integración unificada ofrece una única API, un único SDK y un mismo flujo de autenticación. En el widget flotante se muestran las pestañas Chat, Comunidades y Meet únicamente cuando los permisos del proyecto habilitan el módulo. Los datos externos siguen separados de las cuentas y contenidos internos de Wydovibe.
