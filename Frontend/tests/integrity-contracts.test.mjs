import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

test('la traducción global marca los contenedores de conversaciones como contenido privado', async () => {
  const chat = await readFile(resolve(root, 'Frontend/src/pages/app/mensajes/index.astro'), 'utf8');
  assert.match(chat, /id="chat-mensajes" data-user-content/);
  assert.match(chat, /id="lista-conversaciones" data-user-content/);
  const communities = await readFile(resolve(root, 'Frontend/src/pages/app/comunidades/index.astro'), 'utf8');
  assert.match(communities, /id="channel-messages" data-user-content/);
});

test('la migración no elimina datos y define controles de integridad y rate limiting', async () => {
  const sql = await readFile(resolve(root, 'docs/SQL-CORRECCIONES-INTEGRIDAD.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS rate_limits_traduccion/i);
  assert.match(sql, /ADD CONSTRAINT chk_destino_mensaje CHECK/i);
  assert.match(sql, /ADD CONSTRAINT chk_reportes_destino CHECK/i);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\s+(mensajes|reportes|usuarios)\b/i);
});

test('el rate limiting del backend usa el contador SQL y no un Map local', async () => {
  const servicio = await readFile(resolve(root, 'backend/src/traduccion/traduccion.service.ts'), 'utf8');
  assert.match(servicio, /INSERT INTO rate_limits_traduccion/);
  assert.match(servicio, /createHmac\('sha256'/);
  assert.doesNotMatch(servicio, /new Map<string,\s*\{\s*inicio:/);
});


test('los paneles administrativos y de configuración excluyen datos personales de traducción', async () => {
  const config = await readFile(resolve(root, 'Frontend/src/pages/app/configuracion/index.astro'), 'utf8');
  assert.match(config, /id="lista-bloqueados" data-user-content/);
  assert.match(config, /id="lista-reportes" data-user-content/);
  assert.match(config, /id="reporte-usuario" data-user-content/);
  const admin = await readFile(resolve(root, 'Frontend/src/pages/app/administracion/index.astro'), 'utf8');
  assert.match(admin, /id="users-table" data-user-content/);
  assert.match(admin, /id="reports-list" data-user-content/);
  assert.match(admin, /id="activity-table" data-user-content/);
  const meet = await readFile(resolve(root, 'Frontend/src/pages/app/meet/index.astro'), 'utf8');
  assert.match(meet, /id="meet-contacts-list" data-user-content/);
});


test('la traducción usa el motor local Apertium en dirección español a quechua cusqueño', async () => {
  const servicio = await readFile(resolve(root, 'backend/src/traduccion/traduccion.service.ts'), 'utf8');
  const sidecar = await readFile(resolve(root, 'services/apertium/server.py'), 'utf8');
  const compose = await readFile(resolve(root, 'compose.apertium.yaml'), 'utf8');
  assert.match(servicio, /APERTIUM_URL/);
  assert.match(servicio, /APERTIUM_SERVICE_TOKEN/);
  assert.match(servicio, /X-Internal-Token/);
  assert.doesNotMatch(servicio, /GOOGLE_TRANSLATE_API_KEY|translation\.googleapis\.com/);
  assert.match(sidecar, /APERTIUM_PAIR_MODE.*spa-quz/);
  assert.match(sidecar, /hmac\.compare_digest/);
  assert.match(compose, /127\.0\.0\.1:2737:2737/);
  assert.match(compose, /services\/apertium\/\.env/);
  assert.doesNotMatch(compose, /backend\/\.env/);
});
