/**
 * Selectores que contienen texto ajeno a la interfaz y nunca debe enviarse
 * automáticamente al proveedor de traducción global.
 */
export const SELECTOR_CONTENIDO_PRIVADO =
  '[data-no-translate], [data-user-content], [data-private-content]';

export const SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE =
  `script, style, noscript, svg, canvas, iframe, object, pre, code, kbd, samp, ${SELECTOR_CONTENIDO_PRIVADO}`;
