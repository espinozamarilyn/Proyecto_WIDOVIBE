import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const backend = resolve(root, '../backend');
const readFront = (path) => readFile(resolve(root, path), 'utf8');
const readBack = (path) => readFile(resolve(backend, path), 'utf8');

test('contactos renderiza contactos con su propio identificador y solicitudes recibidas con ancla de notificación', async () => {
  const source = await readFront('src/pages/app/contactos/index.astro');
  assert.match(source, /data-contacto-id="\$\{escapar\(contacto\.id\)\}"/);
  assert.match(source, /data-solicitud-id="\$\{escapar\(solicitud\.id\)\}"/);
  assert.doesNotMatch(source, /contactos\.map\(\(contacto\)\s*=>\s*`[\s\S]{0,160}escapar\(solicitud\.id\)/);
  assert.match(source, /elemento\.dataset\.solicitudId === solicitudInicial/);
});

test('búsqueda de contactos distingue estado inicial, espera de búsqueda y ausencia real de resultados', async () => {
  const source = await readFront('src/pages/app/contactos/index.astro');
  assert.match(source, /Pulsa «Buscar» para consultar contactos/);
  assert.match(source, /No se encontraron usuarios para/);
  assert.match(source, /Buscando personas/);
  assert.match(source, /busquedaEjecutada = false/);
});

test('las notificaciones de solicitudes de comunidad abren directamente el panel de solicitudes', async () => {
  const notifications = await readFront('src/pages/app/notificaciones/index.astro');
  const communities = await readFront('src/pages/app/comunidades/index.astro');
  assert.match(notifications, /parametros\.set\('abrirSolicitudes', '1'\)/);
  assert.match(communities, /abrirSolicitudesPendientes && esAdministradorComunidad\(\)/);
  assert.match(communities, /await abrirSolicitudes\(false\)/);
});

test('el formulario por ID se limita a comunidades privadas y las comunidades públicas permiten unirse directamente', async () => {
  const page = await readFront('src/pages/app/comunidades/index.astro');
  const service = await readFront('src/services/api/comunidades.service.ts');
  assert.match(page, /ID de la comunidad privada/);
  assert.match(page, /await comunidadesService\.solicitarIngreso\(id\)/);
  assert.match(page, /data-join-id/);
  assert.match(page, /await comunidadesService\.unirse\(id\)/);
  assert.match(service, /solicitarIngreso\(id: string\)/);
});

test('chats y canales reintentan texto al recuperar conexión sin cambiar la clave de idempotencia', async () => {
  const chat = await readFront('src/pages/app/mensajes/index.astro');
  const chatSocket = await readFront('src/services/api/mensajes.socket.ts');
  const communities = await readFront('src/pages/app/comunidades/index.astro');
  const channelSocket = await readFront('src/services/api/canales-socket.service.ts');
  const service = await readBack('src/mensajes/mensajes.service.ts');
  assert.match(chat, /window\.addEventListener\('online'/);
  assert.match(chat, /reintentarPendientesAlReconectar/);
  assert.match(chat, /claveIdempotencia: pendiente\.clave/);
  assert.match(chatSocket, /reconnectionAttempts: Infinity/);
  assert.match(communities, /guardarEnviosCanalPendientes\(\)/);
  assert.match(communities, /reintentarEnviosCanalPendientes/);
  assert.match(communities, /claveIdempotencia: pendiente\.claveIdempotencia/);
  assert.match(channelSocket, /reconnectionAttempts: Infinity/);
  assert.match(service, /error\.code === 'P2002'/);
  assert.match(service, /La clave de idempotencia ya fue utilizada con otro contenido/);
});

test('el chat encola varios mensajes offline, los reenvía en orden y mantiene el esqueleto de carga', async () => {
  const chat = await readFront('src/pages/app/mensajes/index.astro');
  const socket = await readFront('src/services/api/socket.service.ts');
  assert.match(chat, /const sinConexion = !navigator\.onLine \|\| !socketService\.estaConectado\(\)/);
  assert.match(chat, /mensajesPendientes\.push\(pendiente\)/);
  assert.match(chat, /Puedes seguir enviando/);
  assert.doesNotMatch(chat, /const reintentoExistente = mensajesPendientes\.find/);
  assert.match(chat, /while \(navigator\.onLine && socketService\.estaConectado\(\) && conversacionActiva\)/);
  assert.match(chat, /claveIdempotencia: pendiente\.clave/);
  assert.match(chat, /window\.addEventListener\('online'/);
  assert.match(chat, /socket\.on\('connect'/);
  assert.match(socket, /timeout\(45000\)\.emit\(/);
  assert.match(chat, /function mostrarEsqueletoHistorial/);
  assert.match(chat, /chat-loading-bubble/);
  assert.match(chat, /setAttribute\('aria-busy', 'true'\)/);
});

test('los archivos y las notas de voz no se marcan como persistidos cuando solo se guarda texto pendiente', async () => {
  const chat = await readFront('src/pages/app/mensajes/index.astro');
  const communities = await readFront('src/pages/app/comunidades/index.astro');
  assert.match(chat, /filter\(item => item\.archivo === null\)/);
  assert.match(chat, /no la cierres ni recargues|archivo o la nota de voz sigue disponible/i);
  assert.match(communities, /conArchivo: Boolean\(file\)/);
  assert.match(communities, /filter\(\(\[, item\]\) => !item\.conArchivo\)/);
});

test('las notas de voz diferencian grabar y dictar y gestionan fallos del MediaRecorder', async () => {
  const chat = await readFront('src/pages/app/mensajes/index.astro');
  const tools = await readFront('src/components/common/GlobalAssist.astro');
  assert.match(chat, /aria-label="Grabar nota de voz"/);
  assert.match(chat, /addEventListener\('error'/);
  assert.match(chat, /getUserMedia\(\{ audio: true \}\)/);
  assert.match(chat, /Cancelar grabación/);
  assert.match(tools, /Dictar en el campo seleccionado/);
  assert.match(tools, /Iniciar dictado por voz/);
  assert.match(tools, /Dictar en el campo seleccionado/);
});

test('Meet distingue abandonar la sala de finalizarla para todos y restringe el cierre al anfitrión', async () => {
  const page = await readFront('src/pages/app/meet/sala/index.astro');
  assert.match(page, /async function salirDeReunion/);
  assert.match(page, /La sala seguirá disponible para los demás participantes/);
  assert.match(page, /async function finalizarParaTodos/);
  assert.match(page, /if \(!room\?\.es_anfitrion \|\| finalizandoSala \|\| joining\) return/);
  assert.match(page, /meetService\.finalizar\(room\.codigo\)/);
});

test('perfil y configuración guardan los cambios en el backend y vuelven a renderizar el perfil', async () => {
  const profile = await readFront('src/pages/app/perfil/index.astro');
  const settings = await readFront('src/pages/app/configuracion/index.astro');
  assert.match(profile, /usuariosService\.actualizarPerfil\(/);
  assert.match(profile, /renderizar\(await usuariosService\.actualizarPerfil/);
  assert.match(settings, /configuracionService\.actualizar\(/);
  assert.match(settings, /configuracion = await configuracionService\.actualizar/);
});

test('reportar un mensaje usa el formulario de forma asíncrona sin cerrar antes de recibir respuesta', async () => {
  const page = await readFront('src/pages/app/mensajes/index.astro');
  assert.match(page, /aria-labelledby="titulo-reportar-mensaje"/);
  assert.match(page, /async function enviarReporteMensaje\(evento: Event\)[\s\S]{0,100}evento\.preventDefault\(\)/);
  assert.match(page, /await seguridadService\.crearReporte\(/);
  assert.match(page, /dialogReportarMensaje\?\.close\(\)/);
  assert.match(page, /error-reporte-mensaje/);
});

test('las mejoras visuales contemplan desbordamiento, diálogos pequeños y tooltips fuera de los controles', async () => {
  const global = await readFront('src/styles/global.css');
  const profile = await readFront('src/pages/app/perfil/index.astro');
  const communities = await readFront('src/pages/app/comunidades/index.astro');
  const tools = await readFront('src/components/common/GlobalAssist.astro');
  assert.match(global, /overflow-wrap: anywhere/);
  assert.match(global, /max-height: 92dvh/);
  assert.match(global, /right-tool-button\[data-tooltip\]::after/);
  assert.match(profile, /grid gap-5 lg:grid-cols-\[300px_minmax\(0,1fr\)\]/);
  assert.match(communities, /@media\(max-width:760px\)/);
  assert.match(tools, /data-tooltip=/);
});
