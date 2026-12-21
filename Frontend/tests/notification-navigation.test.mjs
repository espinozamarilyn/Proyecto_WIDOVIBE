import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const leer = (ruta) => readFile(resolve(root, ruta), 'utf8');

test('los avisos de mensaje resuelven el chat mediante una ruta protegida del backend', async () => {
  const pagina = await leer('src/pages/app/notificaciones/index.astro');
  const servicio = await leer('src/services/api/mensajes.service.ts');
  assert.match(pagina, /obtenerConversacionPorMensaje\(referencia\)/);
  assert.match(pagina, /conversacionId=\$\{encodeURIComponent\(destino\.conversacionId\)\}/);
  assert.match(servicio, /mensajes\/referencia\//);
});

test('contactos y reportes reciben parámetros de destino y resaltan el elemento', async () => {
  const contactos = await leer('src/pages/app/contactos/index.astro');
  const configuracion = await leer('src/pages/app/configuracion/index.astro');
  const administracion = await leer('src/pages/app/administracion/index.astro');
  assert.match(contactos, /solicitudId/);
  assert.match(contactos, /data-solicitud-id/);
  assert.match(configuracion, /reporteId/);
  assert.match(configuracion, /data-reporte-id/);
  assert.match(administracion, /data-report-id/);
});


test('la resolución de mensajes exige JWT y valida participación activa', async () => {
  const controller = await readFile(resolve(root, '../backend/src/mensajes/mensajes.controller.ts'), 'utf8');
  const service = await readFile(resolve(root, '../backend/src/mensajes/mensajes.service.ts'), 'utf8');
  assert.match(controller, /@UseGuards\(JwtAuthGuard\)/);
  assert.match(controller, /@Get\('referencia\/:mensajeId\/conversacion'\)/);
  assert.match(service, /await this\.comprobarParticipacion\(usuarioId, mensaje\.conversacion_id\)/);
  assert.match(service, /throw new NotFoundException\('No se encontró el mensaje solicitado\.'/);
});
