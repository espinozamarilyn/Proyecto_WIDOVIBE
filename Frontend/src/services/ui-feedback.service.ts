import { multimodalFeedback } from './multimodal-feedback.service';

export type TipoAvisoUI = 'success' | 'error' | 'info' | 'warning';

function asegurarRegionAvisos(): HTMLElement {
  let region = document.getElementById('wydovibe-toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'wydovibe-toast-region';
    region.className = 'wydovibe-toast-region';
    region.setAttribute('aria-label', 'Mensajes del sistema');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-relevant', 'additions');
    document.body.append(region);
  }
  return region;
}

function buscarDestinoDeError(): HTMLElement | null {
  const candidatos = document.querySelectorAll<HTMLElement>(
    '[aria-invalid="true"], [data-error-focus], .inline-error, [role="alert"]',
  );
  for (const elemento of candidatos) {
    if (elemento.closest('.wydovibe-toast-region, .wydovibe-confirm-native, .wydovibe-dictionary-dialog')) continue;
    if (!elemento.textContent?.trim() && !elemento.matches('[aria-invalid="true"]')) continue;
    if (elemento.getClientRects().length === 0) continue;
    return elemento;
  }
  return null;
}

export function mostrarMensajeUI(
  mensaje: string,
  tipo: TipoAvisoUI = 'success',
  duracion?: number,
): void {
  if (typeof document === 'undefined' || !mensaje.trim()) return;

  const region = asegurarRegionAvisos();
  const toast = document.createElement('div');
  toast.className = `wydovibe-toast is-${tipo}`;
  toast.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  toast.setAttribute('aria-atomic', 'true');

  const icono = document.createElement('span');
  icono.className = 'wydovibe-toast-icon';
  icono.setAttribute('aria-hidden', 'true');
  icono.textContent = tipo === 'success' ? '✓' : tipo === 'error' ? '!' : tipo === 'warning' ? '⚠' : 'i';

  const texto = document.createElement('p');
  texto.className = 'wydovibe-toast-message';
  texto.textContent = mensaje;

  const destinoError = tipo === 'error' ? buscarDestinoDeError() : null;
  let accionError: HTMLButtonElement | null = null;
  if (destinoError) {
    accionError = document.createElement('button');
    accionError.type = 'button';
    accionError.className = 'wydovibe-toast-action';
    accionError.textContent = 'Ver error';
    accionError.addEventListener('click', () => {
      destinoError.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!destinoError.matches('input, textarea, select, button, a, [tabindex]')) {
        destinoError.tabIndex = -1;
      }
      destinoError.focus({ preventScroll: true });
      destinoError.classList.add('wydovibe-error-target');
      window.setTimeout(() => destinoError.classList.remove('wydovibe-error-target'), 1800);
    });
  }

  const cerrar = document.createElement('button');
  cerrar.type = 'button';
  cerrar.className = 'wydovibe-toast-close';
  cerrar.setAttribute('aria-label', 'Cerrar mensaje');
  cerrar.textContent = '×';

  let timer = 0;
  const quitar = () => {
    window.clearTimeout(timer);
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 280);
  };
  cerrar.addEventListener('click', quitar);
  toast.append(icono, texto);
  if (accionError) toast.append(accionError);
  toast.append(cerrar);
  region.append(toast);
  requestAnimationFrame(() => toast.classList.add('is-visible'));

  const duracionesMinimas: Record<TipoAvisoUI, number> = {
    success: 5000,
    error: 9000,
    info: 4500,
    warning: 7000,
  };
  const tiempoVisible = duracion === undefined
    ? duracionesMinimas[tipo]
    : Math.max(duracion, duracionesMinimas[tipo]);
  if (tiempoVisible > 0) timer = window.setTimeout(quitar, tiempoVisible);

  // Cada resultado genera su firma sonora/táctil desde un único punto.
  // El servicio evita duplicarla si una pantalla también la solicita de forma explícita.
  if (tipo === 'success') void multimodalFeedback.exito();
  else if (tipo === 'error') void multimodalFeedback.error();

  // La locución es opcional. Se omite mientras se está dictando para no competir con el micrófono.
  multimodalFeedback.hablar(mensaje);
}

export interface OpcionesConfirmacion {
  titulo?: string;
  confirmar?: string;
  cancelar?: string;
  peligro?: boolean;
}

let colaConfirmaciones: Promise<void> = Promise.resolve();
let secuenciaConfirmacion = 0;

function mostrarConfirmacion(
  mensaje: string,
  opciones: OpcionesConfirmacion,
): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);

  const {
    titulo = 'Confirma esta acción',
    confirmar = 'Continuar',
    cancelar = 'Cancelar',
    peligro = false,
  } = opciones;

  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'wydovibe-confirm-native';
    dialog.setAttribute('aria-modal', 'true');

    const id = `wydovibe-confirm-${++secuenciaConfirmacion}`;
    const panel = document.createElement('section');
    panel.className = 'wydovibe-confirm-dialog';
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-labelledby', `${id}-title`);
    panel.setAttribute('aria-describedby', `${id}-message`);

    const icono = document.createElement('div');
    icono.className = `wydovibe-confirm-icon${peligro ? ' is-danger' : ''}`;
    icono.setAttribute('aria-hidden', 'true');
    icono.textContent = peligro ? '!' : '?';

    const heading = document.createElement('h2');
    heading.id = `${id}-title`;
    heading.className = 'wydovibe-confirm-title';
    heading.textContent = titulo;

    const description = document.createElement('p');
    description.id = `${id}-message`;
    description.className = 'wydovibe-confirm-message';
    description.textContent = mensaje;

    const actions = document.createElement('div');
    actions.className = 'wydovibe-confirm-actions';

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'wydovibe-confirm-cancel';
    cancelButton.textContent = cancelar;

    const acceptButton = document.createElement('button');
    acceptButton.type = 'button';
    acceptButton.className = `wydovibe-confirm-accept${peligro ? ' is-danger' : ''}`;
    acceptButton.textContent = confirmar;

    actions.append(cancelButton, acceptButton);
    panel.append(icono, heading, description, actions);
    dialog.append(panel);
    document.body.append(dialog);

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    let resolved = false;

    const finish = (accepted: boolean) => {
      if (resolved) return;
      resolved = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      previousFocus?.focus({ preventScroll: true });
      if (!accepted) void multimodalFeedback.cancelar();
      resolve(accepted);
    };

    cancelButton.addEventListener('click', () => finish(false));
    acceptButton.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false);
    });

    try {
      dialog.showModal();
      requestAnimationFrame(() => (peligro ? cancelButton : acceptButton).focus());
    } catch {
      // Respaldo para navegadores sin showModal: la UI conserva el mismo
      // contenido, aunque en navegadores modernos se usa la capa superior nativa.
      dialog.setAttribute('open', '');
      dialog.classList.add('is-fallback-open');
      acceptButton.focus();
    }
  });
}

/**
 * Serializa confirmaciones para que dos acciones rápidas no creen modales
 * superpuestos ni compitan por el foco del teclado.
 */
export function confirmarAccion(
  mensaje: string,
  opciones: OpcionesConfirmacion = {},
): Promise<boolean> {
  const siguiente = colaConfirmaciones.then(
    () => mostrarConfirmacion(mensaje, opciones),
    () => mostrarConfirmacion(mensaje, opciones),
  );
  colaConfirmaciones = siguiente.then(() => undefined, () => undefined);
  return siguiente;
}
