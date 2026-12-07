/**
 * Fachada tipada para el catálogo local español–quechua sureño.
 * Las equivalencias y el resolvedor viven en quechua-dictionary-core.mjs,
 * compartidos con las pruebas para verificar el comportamiento real.
 */
export {
  DICCIONARIO_QUECHUA,
  buscarEntradasQuechua,
  resolverTraduccionLocalQuechua,
} from './quechua-dictionary-core.mjs';
export type { EntradaQuechua } from './quechua-dictionary-core.mjs';
