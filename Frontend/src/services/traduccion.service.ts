
import { resolverTraduccionLocalQuechua } from './quechua-dictionary';

interface RespuestaTraduccion {
  traducciones?: unknown;
  omitidas?: unknown;
  message?: unknown;
}

interface ResultadoLote {
  traducciones: string[];
  omitidas: Set<number>;
}

export interface ResultadoTraduccionQuechua {
  traducciones: string[];
  exitosas: boolean[];
  advertencia?: string;
}

const API_URL = import.meta.env.PUBLIC_API_URL?.replace(/\/$/, '');
const CACHE_KEY_ANTERIOR = 'wydovibe_traduccion_quechua_cache_v1';
const MAX_CACHE_ENTRIES = 500;

// Caché temporal en memoria. No se almacenan frases en localStorage.
const cache = new Map<string, string>();

// Elimina una caché persistente de una versión anterior del traductor.
if (typeof localStorage !== 'undefined') {
  try {
    localStorage.removeItem(CACHE_KEY_ANTERIOR);
  } catch {
    // El navegador puede bloquear el almacenamiento.
  }
}

function limpiarSalidaApertium(traduccion: string): string {
  return traduccion.replace(/[*#]+(?=\p{L})/gu, '').replace(/[\t ]{2,}/g, ' ').trim();
}

function esSalidaNoFiable(original: string, traduccion: string): boolean {
  const salida = limpiarSalidaApertium(traduccion);
  if (!salida) return true;

  const normalizar = (valor: string) =>
    valor
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .toLocaleLowerCase('es');

  return normalizar(original) === normalizar(salida);
}

const ESPERA_REINTENTO_MS = 1500;
const PAUSA_TRAS_FALLO_MS = 30_000;
const MENSAJE_NO_DISPONIBLE =
  'El traductor no está disponible en este momento. El texto sigue en español; inténtalo de nuevo en unos segundos.';

// Tras un fallo se dejan de enviar solicitudes por un tiempo, para no repetirlas
// con cada cambio de la pantalla.
let pausadoHasta = 0;

export function reiniciarServicioTraduccion(): void {
  pausadoHasta = 0;
}

async function solicitarTraduccion(textos: string[]): Promise<Response> {
  if (Date.now() < pausadoHasta) throw new Error(MENSAJE_NO_DISPONIBLE);

  for (let intento = 0; intento < 2; intento += 1) {
    try {
      const respuesta = await fetch(`${API_URL}/traduccion/quechua`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ textos }),
      });
      if (![502, 503, 504].includes(respuesta.status)) return respuesta;
    } catch {
      // Sin conexión con el backend: se reintenta igual que un 503.
    }

    if (intento === 0) {
      await new Promise((resolver) => setTimeout(resolver, ESPERA_REINTENTO_MS));
    }
  }

  pausadoHasta = Date.now() + PAUSA_TRAS_FALLO_MS;
  throw new Error(MENSAJE_NO_DISPONIBLE);
}

async function enviarLote(textos: string[]): Promise<ResultadoLote> {
  if (!API_URL) {
    throw new Error('No se configuró PUBLIC_API_URL en el frontend.');
  }

  const respuesta = await solicitarTraduccion(textos);

  let datos: RespuestaTraduccion;

  try {
    datos = (await respuesta.json()) as RespuestaTraduccion;
  } catch {
    throw new Error(
      'El servidor de Wydovibe devolvió una respuesta no válida.',
    );
  }

  if (!respuesta.ok) {
    const mensaje = datos.message ?? 'No se pudo traducir el contenido.';

    const detalle = Array.isArray(mensaje) ? mensaje.join(', ') : String(mensaje);
    throw new Error(`HTTP ${respuesta.status}: ${detalle}`);
  }

  const traducciones = datos.traducciones;

  if (
    !Array.isArray(traducciones) ||
    traducciones.length !== textos.length ||
    traducciones.some(
      (texto) => typeof texto !== 'string' || !texto.trim(),
    )
  ) {
    throw new Error(
      'El servidor devolvió una cantidad incompleta de traducciones.',
    );
  }

  const omitidas = new Set<number>();

  if (Array.isArray(datos.omitidas)) {
    datos.omitidas.forEach((indice) => {
      if (
        typeof indice === 'number' &&
        Number.isInteger(indice) &&
        indice >= 0 &&
        indice < textos.length
      ) {
        omitidas.add(indice);
      }
    });
  }

  return {
    traducciones: traducciones as string[],
    omitidas,
  };
}

/**
 * Traduce frases conocidas con el diccionario local y el resto con Apertium.
 * Una salida no fiable conserva el texto original y queda marcada como fallida.
 */
export async function traducirTextosQuechua(
  textos: string[],
): Promise<ResultadoTraduccionQuechua> {
  if (!textos.length) {
    return { traducciones: [], exitosas: [] };
  }

  const resultado = new Array<string>(textos.length);
  const exitosas = new Array<boolean>(textos.length).fill(false);
  const pendientes = new Map<string, number[]>();
  const advertencias: string[] = [];

  textos.forEach((texto, indice) => {
    const clave = texto.trim();

    if (!clave) {
      resultado[indice] = texto;
      return;
    }

    // Primero se consulta el vocabulario local conocido.
    const fraseDirecta = resolverTraduccionLocalQuechua(clave);

    if (fraseDirecta) {
      resultado[indice] = fraseDirecta;
      exitosas[indice] = true;
      return;
    }

    // Después se consulta la caché temporal.
    const guardado = cache.get(clave);

    if (guardado !== undefined) {
      resultado[indice] = guardado;
      exitosas[indice] = true;
      return;
    }

    const indices = pendientes.get(clave) ?? [];
    indices.push(indice);
    pendientes.set(clave, indices);
  });

  const entradas = [...pendientes.keys()];

  for (let inicio = 0; inicio < entradas.length;) {
    const lote: string[] = [];
    let caracteres = 0;

    while (inicio < entradas.length && lote.length < 40) {
      const siguiente = entradas[inicio];

      if (
        lote.length > 0 &&
        caracteres + siguiente.length > 4200
      ) {
        break;
      }

      lote.push(siguiente);
      caracteres += siguiente.length;
      inicio += 1;
    }

    let respuesta: ResultadoLote;
    try {
      respuesta = await enviarLote(lote);
    } catch (error) {
      // El catálogo local debe seguir funcionando aunque el servicio remoto
      // de Apertium no esté disponible. Los pendientes quedan en español.
      const mensaje = error instanceof Error ? error.message : 'Apertium no está disponible.';
      if (!advertencias.includes(mensaje)) advertencias.push(mensaje);
      lote.forEach((origen) => {
        const posiciones = pendientes.get(origen) ?? [];
        for (const posicion of posiciones) {
          resultado[posicion] = textos[posicion];
          exitosas[posicion] = false;
        }
      });
      continue;
    }

    lote.forEach((origen, indice) => {
      const destino = limpiarSalidaApertium(respuesta.traducciones[indice]);

      const noFiable =
        respuesta.omitidas.has(indice) ||
        esSalidaNoFiable(origen, destino);

      const posiciones = pendientes.get(origen) ?? [];

      if (noFiable) {
        // Mantiene el español original y no guarda este resultado en caché.
        for (const posicion of posiciones) {
          resultado[posicion] = textos[posicion];
          exitosas[posicion] = false;
        }

        return;
      }

      cache.set(origen, destino);

      for (const posicion of posiciones) {
        resultado[posicion] = destino;
        exitosas[posicion] = true;
      }
    });

    while (cache.size > MAX_CACHE_ENTRIES) {
      const primera = cache.keys().next().value as string | undefined;

      if (primera === undefined) break;

      cache.delete(primera);
    }
  }

  return {
    traducciones: resultado,
    exitosas,
    ...(advertencias.length ? { advertencia: advertencias.join(' ') } : {}),
  };
}

export function limpiarCacheTraducciones(): void {
  cache.clear();
}
