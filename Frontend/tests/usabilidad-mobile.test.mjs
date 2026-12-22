import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFile(resolve(root, ruta), 'utf8');

test('el perfil y configuración ofrecen objetivos táctiles de al menos 44 px', async () => {
  const css = await leer('src/styles/global.css');
  assert.match(css, /@media\s*\(pointer:\s*coarse\)/);
  for (const selector of [
    '.config-tab', '#perfil-quitar-foto', '#perfil-restablecer', '#perfil-guardar',
    '#guardar-configuracion', '#probar-sonido', '#recargar-bloqueados',
    '#enviar-reporte', '#recargar-reportes', '[data-action="desbloquear"]',
  ]) assert.ok(css.includes(selector), `Falta objetivo táctil para ${selector}`);
  assert.match(css, /min-height:\s*44px/);
});

test('las pestañas de configuración conservan navegación por teclado', async () => {
  const config = await leer('src/pages/app/configuracion/index.astro');
  assert.match(config, /role="tablist"/);
  assert.match(config, /role="tab"/);
  assert.match(config, /ArrowDown.*ArrowRight/);
  assert.match(config, /ArrowUp.*ArrowLeft/);
  assert.match(config, /evento\.key === 'Home'/);
  assert.match(config, /evento\.key === 'End'/);
});

test('los borradores de canales se aíslan por usuario y canal, se restauran y limpian tras el envío', async () => {
  const comunidades = await leer('src/pages/app/comunidades/index.astro');
  assert.match(comunidades, /wydovibe_borrador_canal_\$\{estado\.usuarioId\}_\$\{canalId\}/);
  assert.match(comunidades, /localStorage\.setItem\(clave, input\.value\)/);
  assert.match(comunidades, /localStorage\.getItem\(claveBorradorCanal\(canalId\)\)/);
  assert.match(comunidades, /localStorage\.removeItem\(claveBorradorCanal\(canalId\)\)/);
  assert.match(comunidades, /guardarBorradorCanal\(\)/);
});

test('el diccionario se ajusta al viewport visual y al teclado virtual', async () => {
  const asistente = await leer('src/components/common/GlobalAssist.astro');
  assert.match(asistente, /window\.visualViewport\?\.height/);
  assert.match(asistente, /visualViewport\?\.addEventListener\('resize'/);
  assert.match(asistente, /dialogo\.addEventListener\('focusin'/);
  assert.match(asistente, /activo\.scrollIntoView\(\{ block: 'nearest'/);
});


test('Meet amplía los controles pequeños en pantallas táctiles', async () => {
  const meet = await leer('src/pages/app/meet/sala/index.astro');
  assert.match(meet, /@media\s*\(pointer:\s*coarse\)/);
  for (const selector of [
    '.room-back', '.room-soft-button', '.room-danger-button', '.room-copy-row button',
    '.invite-dialog-heading button', '.invite-cancel', '.invite-confirm',
    '.media-permission-notice button',
  ]) assert.ok(meet.includes(selector), `Falta ajuste táctil de Meet para ${selector}`);
  assert.match(meet, /\.invite-search\s*\{\s*min-height:\s*44px;\s*height:\s*44px;/);
});
