import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFile(resolve(root, ruta), 'utf8');

test('PWA declara manifest, iconos y registro del service worker', async () => {
  const layout = await leer('src/layouts/Layout.astro');
  const manifest = JSON.parse(await leer('public/manifest.webmanifest'));
  assert.match(layout, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(layout, /serviceWorker\.register\('\/service-worker\.js'/);
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.equal(manifest.start_url, '/');
});

test('el service worker no almacena API, sesiones, rutas privadas ni documentos HTML', async () => {
  const worker = await leer('public/service-worker.js');
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /url\.pathname\.startsWith\('\/socket\.io\/'\)/);
  assert.match(worker, /url\.pathname\.startsWith\('\/restablecer-contrasena\/'\)/);
  assert.match(worker, /Nunca guardar documentos HTML/);
  assert.match(worker, /solicitud\.mode === 'navigate'/);
  assert.match(worker, /caches\.match\('\/offline\.html'\)/);
});
