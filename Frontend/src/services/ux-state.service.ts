export type EstadoUX = 'loading' | 'error' | 'ideal' | 'empty' | 'partial';

export interface OpcionesEstadoUX {
  retry?: () => void | Promise<void>;
  retryLabel?: string;
  preserveContent?: boolean;
  colspan?: number;
  skeletonRows?: number;
}

const CONFIG_ESTADOS: Record<Exclude<EstadoUX, 'ideal'>, { icono: string; clase: string; role: 'status' | 'alert' }> = {
  loading: { icono: '', clase: 'ux-state-loading', role: 'status' },
  error: { icono: '!', clase: 'ux-state-error', role: 'alert' },
  empty: { icono: '○', clase: 'ux-state-empty', role: 'status' },
  partial: { icono: 'i', clase: 'ux-state-partial', role: 'status' },
};

/**
 * Aplica los cinco estados UX sin cambiar el contenedor ni sus clases de diseño.
 * Loading usa un spinner real y placeholders animados; error ofrece reintento;
 * partial mantiene los datos disponibles; empty informa que no hay contenido.
 */
export function establecerEstadoUX(
  contenedor: HTMLElement | null,
  estado: EstadoUX,
  mensaje = '',
  opciones: OpcionesEstadoUX = {},
): void {
  if (!contenedor) return;

  contenedor.dataset.uxState = estado;
  contenedor.setAttribute('aria-busy', estado === 'loading' ? 'true' : 'false');
  contenedor.querySelectorAll(':scope > [data-ux-feedback]').forEach((nodo) => nodo.remove());

  if (estado === 'ideal') return;

  // Loading nunca desmonta el contenido existente: conserva la estructura de
  // tarjetas/tablas y coloca el indicador al principio mientras se actualiza.
  // Partial conserva datos previos; error/empty muestran su propio estado.
  const conservar = estado === 'loading' ||
    (estado === 'partial' && opciones.preserveContent !== false);
  if (!conservar) contenedor.replaceChildren();

  const tabla = contenedor.tagName === 'TBODY' || contenedor.tagName === 'THEAD' || contenedor.tagName === 'TFOOT';
  const config = CONFIG_ESTADOS[estado];
  const panel = document.createElement('div');
  panel.className = `ux-state-feedback ${config.clase}`;
  panel.dataset.uxFeedback = 'true';
  panel.setAttribute('role', config.role);
  panel.setAttribute('aria-live', estado === 'error' ? 'assertive' : 'polite');

  const encabezado = document.createElement('div');
  encabezado.className = 'ux-state-heading';
  if (estado === 'loading') {
    const spinner = document.createElement('span');
    spinner.className = 'ux-state-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    encabezado.append(spinner);
  } else {
    const icono = document.createElement('span');
    icono.className = 'ux-state-icon';
    icono.setAttribute('aria-hidden', 'true');
    icono.textContent = config.icono;
    encabezado.append(icono);
  }

  const texto = document.createElement('span');
  texto.className = 'ux-state-message';
  texto.textContent = mensaje;
  encabezado.append(texto);
  panel.append(encabezado);

  if (estado === 'loading') {
    const skeleton = document.createElement('div');
    skeleton.className = 'ux-skeleton-list';
    skeleton.setAttribute('aria-hidden', 'true');
    const filas = Math.max(0, Math.min(opciones.skeletonRows ?? 3, 5));
    for (let indice = 0; indice < filas; indice += 1) {
      const fila = document.createElement('div');
      fila.className = 'ux-skeleton-row';
      const avatar = document.createElement('span');
      avatar.className = 'ux-skeleton-avatar';
      const textos = document.createElement('span');
      textos.className = 'ux-skeleton-lines';
      const lineaPrincipal = document.createElement('span');
      lineaPrincipal.className = 'ux-skeleton-line ux-skeleton-line-main';
      const lineaSecundaria = document.createElement('span');
      lineaSecundaria.className = 'ux-skeleton-line ux-skeleton-line-secondary';
      textos.append(lineaPrincipal, lineaSecundaria);
      fila.append(avatar, textos);
      skeleton.append(fila);
    }
    if (filas) panel.append(skeleton);
  }

  if (estado === 'error' && opciones.retry) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'ux-state-retry';
    boton.textContent = opciones.retryLabel || 'Reintentar';
    boton.addEventListener('click', () => {
      boton.disabled = true;
      void Promise.resolve()
        .then(() => opciones.retry?.())
        .catch(() => undefined)
        .finally(() => {
          if (boton.isConnected) boton.disabled = false;
        });
    });
    panel.append(boton);
  }

  if (tabla) {
    const fila = document.createElement('tr');
    fila.dataset.uxFeedback = 'true';
    const celda = document.createElement('td');
    celda.colSpan = opciones.colspan || contenedor.closest('table')?.querySelectorAll('thead th').length || 1;
    celda.append(panel);
    fila.append(celda);
    contenedor.prepend(fila);
  } else if (contenedor.tagName === 'UL' || contenedor.tagName === 'OL') {
    const item = document.createElement('li');
    item.dataset.uxFeedback = 'true';
    item.append(panel);
    contenedor.prepend(item);
  } else {
    contenedor.prepend(panel);
  }
}
