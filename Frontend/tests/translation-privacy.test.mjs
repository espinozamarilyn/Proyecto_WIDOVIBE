import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
import { SELECTOR_CONTENIDO_PRIVADO, SELECTOR_CONTENIDO_SENSIBLE, SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE, SELECTOR_EXCEPCION_UI_EN_CONTENIDO } from '../src/utils/translation-privacy.mjs';

test('la traducción global excluye contenido de usuarios y datos privados', () => {
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-user-content/);
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-private-content/);
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-no-translate/);
  assert.ok(SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE.includes(SELECTOR_CONTENIDO_SENSIBLE));
  assert.match(SELECTOR_EXCEPCION_UI_EN_CONTENIDO, /data-translate-ui/);
  assert.doesNotMatch(SELECTOR_EXCEPCION_UI_EN_CONTENIDO, /(^|, )button/);
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-user-content/);
});

test('la traducción global excluye código y elementos no textuales', () => {
  for (const selector of ['script', 'style', 'svg', 'canvas', 'iframe', 'pre', 'code']) {
    assert.ok(SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE.includes(selector));
  }
});


test('la traducción de pantalla incluye el contenido de usuario y no altera lo escrito en campos', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(resolve(here, '../src/components/common/GlobalAssist.astro'), 'utf8');
  assert.doesNotMatch(source, /closest\('\[data-user-content\]'\)/);
  assert.match(source, /const excluir = `input, textarea/);
});
