import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buscarEntradasQuechua, resolverTraduccionLocalQuechua } from '../src/services/quechua-dictionary-core.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = resolve(here, '..');
const catalogPath = resolve(frontend, 'src/i18n/quechua-cusqueno.json');

const normalizar = (texto) => texto
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .replace(/[’‘']/g, '')
  .replace(/[¿?¡!.,;:…]/g, ' ')
  .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .toLocaleLowerCase('es');

test('el catálogo local contiene una base amplia de términos y frases', async () => {
  const catalogo = JSON.parse(await readFile(catalogPath, 'utf8'));
  assert.equal(catalogo.meta.idiomaOrigen, 'es');
  assert.equal(catalogo.meta.idiomaDestino, 'quz');
  assert.ok(catalogo.terminos.length >= 100, 'debe contener al menos 100 términos');
  assert.ok(catalogo.frases.length >= 70, 'debe contener al menos 70 frases');
  assert.ok(catalogo.meta.fuentes.length >= 2, 'debe declarar las fuentes de referencia');
});

test('cada equivalencia tiene original, traducción, estado y fuente o nota', async () => {
  const catalogo = JSON.parse(await readFile(catalogPath, 'utf8'));
  for (const entrada of [...catalogo.terminos, ...catalogo.frases]) {
    assert.ok(entrada.espanol?.trim(), 'falta el texto español');
    assert.ok(entrada.quechua?.trim(), `falta el texto quechua para ${entrada.espanol}`);
    assert.ok(entrada.estado, `falta estado para ${entrada.espanol}`);
    assert.ok(entrada.fuente || entrada.nota, `falta referencia para ${entrada.espanol}`);
    assert.doesNotMatch(entrada.quechua, /[*#]\s*\p{L}/u, `marcador técnico en ${entrada.espanol}`);
    assert.doesNotMatch(entrada.quechua, /^\.\.\.$/, `traducción pendiente presentada como valor para ${entrada.espanol}`);
  }
});

test('las frases completas prioritarias están en el catálogo', async () => {
  const catalogo = JSON.parse(await readFile(catalogPath, 'utf8'));
  const claves = new Set(catalogo.frases.map((entrada) => normalizar(entrada.espanol)));
  for (const frase of [
    'Hola', 'Buenos días', 'Gracias', 'Buscar contactos', 'Crear comunidad',
    'Guardar cambios', 'Nuevo chat', 'Iniciar sesión', 'Cerrar sesión',
    'Unirme a esta comunidad', 'Sin leer', 'Leídas',
  ]) {
    assert.ok(claves.has(normalizar(frase)), `falta la frase: ${frase}`);
  }
});

test('la integración de página consume el contrato traducciones/exitosas y persiste el idioma', async () => {
  const globalAssist = await readFile(resolve(frontend, 'src/components/common/GlobalAssist.astro'), 'utf8');
  assert.match(globalAssist, /resultadoLote\.exitosas\[indice\]/);
  assert.match(globalAssist, /resultadoLote\.traducciones\[indice\]/);
  assert.match(globalAssist, /let totalOmitidos = 0/);
  assert.match(globalAssist, /wydovibe_idioma_interfaz/);
});

test('las notificaciones permiten traducir controles, pero protegen título, contenido y fecha', async () => {
  const page = await readFile(resolve(frontend, 'src/pages/app/notificaciones/index.astro'), 'utf8');
  assert.match(page, /id="lista-notificaciones" class=/);
  assert.doesNotMatch(page, /id="lista-notificaciones" data-user-content/);
  assert.match(page, /<h2 data-user-content/);
  assert.match(page, /<p data-user-content class="mt-1/);
  assert.match(page, /<p data-user-content class="mt-2/);
});


test('el resolvedor real prioriza frases exactas y términos aislados', () => {
  assert.equal(resolverTraduccionLocalQuechua('Buenos días'), 'Allin p’unchay');
  assert.equal(resolverTraduccionLocalQuechua('Hola.'), 'Imaynalla.');
  assert.equal(resolverTraduccionLocalQuechua('¿Cómo te llamas?'), '¿Imataq sutiyki?');
  assert.equal(resolverTraduccionLocalQuechua('  GRACIAS  '), 'Añay');
  assert.equal(resolverTraduccionLocalQuechua('Buscar contactos'), 'Masikunata maskhay');
  assert.equal(resolverTraduccionLocalQuechua('contactos'), 'masikuna');
  assert.equal(resolverTraduccionLocalQuechua('reunión'), 'huñunakuy');
  assert.equal(resolverTraduccionLocalQuechua('Nueva reunión'), 'Musuq huñunakuy');
  assert.equal(resolverTraduccionLocalQuechua('No tienes permiso para realizar esta acción.'), null);
  assert.ok(buscarEntradasQuechua('reunión').some((entrada) => entrada.espanol === 'Nueva reunión'));
});
