/**
 * Excludes user-generated/private text from automatic translation. UI descendants
 * inside a dynamic list can explicitly opt back in with data-translate-ui.
 */
export const SELECTOR_CONTENIDO_PRIVADO =
  '[data-no-translate], [data-private-content], [data-user-content]';

export const SELECTOR_CONTENIDO_SENSIBLE =
  '[data-no-translate], [data-private-content]';

export const SELECTOR_ESTRUCTURAL_NO_TRADUCIBLE =
  `script, style, noscript, svg, canvas, iframe, object, pre, code, kbd, samp, ${SELECTOR_CONTENIDO_SENSIBLE}`;

export const SELECTOR_EXCEPCION_UI_EN_CONTENIDO =
  '[data-translate-ui], .loading-state, .empty-state, .state-message, .ux-state-feedback, .empty-workspace, .no-results';
