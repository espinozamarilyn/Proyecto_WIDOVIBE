import test from 'node:test';
import assert from 'node:assert/strict';
import { SELECTOR_CONTENIDO_PRIVADO, SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE } from '../src/utils/translation-privacy.mjs';

test('la traducción global excluye contenido de usuarios y datos privados', () => {
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-user-content/);
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-private-content/);
  assert.match(SELECTOR_CONTENIDO_PRIVADO, /data-no-translate/);
  assert.ok(SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE.includes(SELECTOR_CONTENIDO_PRIVADO));
});

test('la traducción global excluye código y elementos no textuales', () => {
  for (const selector of ['script', 'style', 'svg', 'canvas', 'iframe', 'pre', 'code']) {
    assert.ok(SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE.includes(selector));
  }
});
