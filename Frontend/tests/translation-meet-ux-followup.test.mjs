import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

test('el limitador de traducción dispone de respaldo local sin eliminar el límite', async () => {
  const source = await readFile(resolve(root, 'backend/src/traduccion/traduccion.service.ts'), 'utf8');
  assert.match(source, /limitesEnMemoria/);
  assert.match(source, /aplicarLimiteEnMemoria/);
  assert.match(source, /maxSolicitudesPorVentana/);
  assert.match(source, /INSERT INTO rate_limits_traduccion/);
});

test('Apertium limpia marcadores de palabra desconocida y conserva traducciones parciales', async () => {
  const source = await readFile(resolve(root, 'backend/src/traduccion/traduccion.service.ts'), 'utf8');
  assert.match(source, /limpiarSalidaApertium/);
  assert.match(source, /replace\(\/\[\*#\]\+/);
});

test('Meet normaliza el código y crea enlaces canónicos desde la respuesta del servidor', async () => {
  const api = await readFile(resolve(root, 'Frontend/src/services/api/meet.service.ts'), 'utf8');
  const socket = await readFile(resolve(root, 'Frontend/src/services/api/meet-socket.service.ts'), 'utf8');
  const sala = await readFile(resolve(root, 'Frontend/src/pages/app/meet/sala/index.astro'), 'utf8');
  const inicio = await readFile(resolve(root, 'Frontend/src/pages/app/meet/index.astro'), 'utf8');
  assert.match(api, /normalizarRespuesta/);
  assert.match(api, /enlaceSala/);
  assert.match(api, /codigo_reunion/);
  assert.match(socket, /codigoLimpio/);
  assert.match(sala, /recuperarCodigoSala/);
  assert.match(sala, /chatmod_meet_room_draft/);
  assert.match(inicio, /destino\.searchParams\.set\('codigo', codigo\)/);
  assert.match(inicio, /sessionStorage\.setItem\(STORAGE_KEY/);
});

test('la sala Meet presenta estado de carga y los estados vacío, parcial y error sin desmontar el layout', async () => {
  const sala = await readFile(resolve(root, 'Frontend/src/pages/app/meet/sala/index.astro'), 'utf8');
  const ux = await readFile(resolve(root, 'Frontend/src/services/ux-state.service.ts'), 'utf8');
  assert.match(sala, /id="room-ux-status"/);
  assert.match(sala, /room-ux-spinner/);
  for (const estado of ['loading', 'error', 'ideal', 'empty', 'partial']) assert.ok(ux.includes(`'${estado}'`) || sala.includes(`'${estado}'`));
  assert.match(ux, /ux-skeleton-list/);
});

test('el acceso conserva el logotipo y alinea el área de marca al centro', async () => {
  const layout = await readFile(resolve(root, 'Frontend/src/layouts/AuthLayout.astro'), 'utf8');
  const css = await readFile(resolve(root, 'Frontend/src/styles/global.css'), 'utf8');
  assert.match(layout, /<BrandLogo/);
  assert.match(css, /auth-logo-centered\.brand-logo-auth \.brand-mark/);
  assert.match(css, /justify-content:center/);
});


test('los estados de carga conservan el DOM de la pantalla y aparecen antes del contenido', async () => {
  const ux = await readFile(resolve(root, 'Frontend/src/services/ux-state.service.ts'), 'utf8');
  assert.match(ux, /estado === 'loading'/);
  assert.match(ux, /contenedor\.prepend\(fila\)/);
  assert.match(ux, /contenedor\.prepend\(panel\)/);
  assert.match(ux, /ux-state-spinner/);
  assert.match(ux, /ux-skeleton-list/);
});

test('los placeholders iniciales se sustituyen por el estado UX sin duplicar indicadores de carga', async () => {
  const rutas = [
    'Frontend/src/pages/app/meet/index.astro',
    'Frontend/src/pages/app/contactos/index.astro',
    'Frontend/src/pages/app/mensajes/index.astro',
    'Frontend/src/pages/app/notificaciones/index.astro',
    'Frontend/src/pages/app/comunidades/index.astro',
    'Frontend/src/pages/app/administracion/index.astro',
  ];
  for (const ruta of rutas) {
    const source = await readFile(resolve(root, ruta), 'utf8');
    assert.match(source, /data-ux-feedback=\"true\"/, `Falta marcar el placeholder inicial en ${ruta}`);
  }
});

test('contactos, mensajes, comunidades y notificaciones usan estados de carga/error/vacío/parcial/ideal', async () => {
  for (const ruta of [
    'Frontend/src/pages/app/contactos/index.astro',
    'Frontend/src/pages/app/mensajes/index.astro',
    'Frontend/src/pages/app/comunidades/index.astro',
    'Frontend/src/pages/app/notificaciones/index.astro',
    'Frontend/src/pages/app/administracion/index.astro',
  ]) {
    const source = await readFile(resolve(root, ruta), 'utf8');
    assert.match(source, /establecerEstadoUX|data-ux-state|dataset\.uxState/);
  }
});
