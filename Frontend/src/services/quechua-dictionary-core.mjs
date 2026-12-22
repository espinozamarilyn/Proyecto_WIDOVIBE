import catalogo from '../i18n/quechua-cusqueno.json' with { type: 'json' };

const convertirEntrada = (entrada) => ({
  espanol: entrada.espanol,
  quechua: entrada.quechua,
  categoria: entrada.categoria,
  estado: entrada.estado,
  fuente: entrada.fuente,
  nota: entrada.nota,
  autoTraducir: entrada.autoTraducir,
});

const terminos = catalogo.terminos;
const frases = catalogo.frases;

function normalizarClave(texto) {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[’‘']/g, '')
    .replace(/[¿?¡!.,;:…]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es');
}


/** Entradas de frases y términos sin repetir la misma clave española. */
const entradasUnicas = new Map();
for (const entrada of [...frases, ...terminos]) {
  const clave = normalizarClave(entrada.espanol);
  if (clave && !entradasUnicas.has(clave)) {
    entradasUnicas.set(clave, convertirEntrada(entrada));
  }
}
export const DICCIONARIO_QUECHUA = [...entradasUnicas.values()];

// Las frases completas tienen prioridad sobre los términos individuales.
const mapaFrases = new Map();
for (const entrada of frases) {
  // Solo las formas documentadas se usan como equivalencias automáticas.
  // Las entradas pendientes siguen visibles en el diccionario para consulta,
  // pero no se presentan como traducciones verificadas de la interfaz.
  if (!entrada.autoTraducir || entrada.estado !== 'documentado') continue;
  const clave = normalizarClave(entrada.espanol);
  if (clave && !mapaFrases.has(clave)) mapaFrases.set(clave, convertirEntrada(entrada));
}

const mapaTerminos = new Map();
for (const entrada of terminos) {
  if (!entrada.autoTraducir || entrada.estado !== 'documentado') continue;
  const clave = normalizarClave(entrada.espanol);
  // Solo acepta términos aislados; no reemplaza palabras en frases libres.
  if (!clave || /\s/u.test(clave) || mapaTerminos.has(clave)) continue;
  mapaTerminos.set(clave, convertirEntrada(entrada));
}

/** Devuelve una equivalencia exacta, nunca una traducción palabra por palabra. */
export function resolverTraduccionLocalQuechua(texto) {
  const clave = normalizarClave(texto);
  if (!clave) return null;
  const traduccion = mapaFrases.get(clave)?.quechua ?? mapaTerminos.get(clave)?.quechua;
  if (!traduccion) return null;

  // Conserva los signos de apertura/cierre si la equivalencia del catálogo
  // no los incluye ya (por ejemplo: “Hola.” -> “Imaynalla.”).
  const apertura = texto.match(/^[¿¡]+/u)?.[0] ?? '';
  const cierre = texto.match(/[?!.,;:…]+$/u)?.[0] ?? '';
  let salida = traduccion;
  if (apertura && !/^[¿¡]/u.test(salida)) salida = `${apertura}${salida}`;
  if (cierre && !/[?!.,;:…]$/u.test(salida)) salida = `${salida}${cierre}`;
  return salida;
}

export function buscarEntradasQuechua(consulta) {
  const termino = normalizarClave(consulta.trim());
  if (!termino) return DICCIONARIO_QUECHUA;
  return DICCIONARIO_QUECHUA.filter((entrada) =>
    normalizarClave(`${entrada.quechua} ${entrada.espanol} ${entrada.categoria} ${entrada.nota ?? ''}`).includes(termino),
  );
}
