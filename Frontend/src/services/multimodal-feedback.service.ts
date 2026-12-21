
type EstadoMultimodal = 'success' | 'error' | 'cancel' | 'progress';

class MultimodalFeedbackService {
  private audio: AudioContext | null = null;
  private intervalo: number | undefined;
  private sonidoActivo = true;
  private vibracionActiva = true;
  private respuestaVozActiva = false;
  private ultimoEstadoEmitido: EstadoMultimodal | null = null;
  private ultimaFirmaEn = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.sonidoActivo = localStorage.getItem('chatmod_sonido') !== 'false';
        this.vibracionActiva = localStorage.getItem('chatmod_vibracion') !== 'false';
        this.respuestaVozActiva = localStorage.getItem('wydovibe_voz_respuesta') === 'true';
      } catch {
        // El servicio sigue funcionando con valores predeterminados cuando el navegador bloquea storage.
      }
    }
  }

  private notificarCambioPreferencias(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wydovibe:preferences-changed', { detail: this.obtenerConfiguracion() }));
    }
  }

  private debeEmitirFirma(estado: EstadoMultimodal): boolean {
    const ahora = Date.now();
    if (this.ultimoEstadoEmitido === estado && ahora - this.ultimaFirmaEn < 900) return false;
    this.ultimoEstadoEmitido = estado;
    this.ultimaFirmaEn = ahora;
    return true;
  }

  // ACTIVAR O DESACTIVAR SONIDO
  configurarSonido(activo: boolean): void {
    this.sonidoActivo = activo;

    if (typeof window !== 'undefined') {
      try { localStorage.setItem('chatmod_sonido', String(activo)); } catch { /* Preferencia solo en memoria. */ }
    }

    if (!activo) {
      this.detenerProgreso();
    }
    this.notificarCambioPreferencias();
  }

  // ACTIVAR O DESACTIVAR VIBRACIÓN
  configurarVibracion(activa: boolean): void {
    this.vibracionActiva = activa;

    if (typeof window !== 'undefined') {
      try { localStorage.setItem('chatmod_vibracion', String(activa)); } catch { /* Preferencia solo en memoria. */ }

      if (!activa && 'vibrate' in navigator) {
        navigator.vibrate(0);
      }
    }
    this.notificarCambioPreferencias();
  }

  // RESPUESTA HABLADA: opcional y desactivada por defecto.
  configurarVoz(activa: boolean): void {
    this.respuestaVozActiva = activa;
    if (typeof window !== 'undefined') {
      try { localStorage.setItem('wydovibe_voz_respuesta', String(activa)); } catch { /* Preferencia en memoria. */ }
      if (!activa && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    }
    this.notificarCambioPreferencias();
  }

  hablar(mensaje: string): void {
    if (!this.respuestaVozActiva || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (document.documentElement.dataset.dictating === 'true') return;
    const texto = mensaje.trim().slice(0, 220);
    if (!texto) return;
    try {
      window.speechSynthesis.cancel();
      const locucion = new SpeechSynthesisUtterance(texto);
      locucion.lang = 'es-PE';
      locucion.rate = 0.96;
      locucion.pitch = 1;
      const voces = window.speechSynthesis.getVoices();
      const vozEspanol = voces.find((voz) => voz.lang.toLowerCase() === 'es-pe')
        ?? voces.find((voz) => voz.lang.toLowerCase().startsWith('es-'));
      if (vozEspanol) locucion.voice = vozEspanol;
      window.speechSynthesis.speak(locucion);
    } catch (error) {
      console.warn('No se pudo reproducir la respuesta hablada:', error);
    }
  }

  // OBTENER CONTEXTO DE AUDIO
  private obtenerAudio(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    try {
      this.audio ??= new AudioContext();
      return this.audio;
    } catch (error) {
      console.error('No se pudo inicializar el audio:', error);
      return null;
    }
  }

  // INICIAR AUDIO
  private async iniciarAudio(): Promise<AudioContext | null> {
    if (!this.sonidoActivo) return null;

    const contexto = this.obtenerAudio();

    if (!contexto) return null;

    try {
      if (contexto.state === 'suspended') {
        await contexto.resume();
      }

      return contexto;
    } catch (error) {
      console.error('Error al iniciar audio:', error);
      return null;
    }
  }

  // REPRODUCIR UN TONO
  private reproducirTono(
    frecuencia: number,
    inicio: number,
    duracion: number,
    volumen: number,
    tipo: OscillatorType = 'sine'
  ): void {
    if (!this.audio) return;

    const oscilador = this.audio.createOscillator();
    const ganancia = this.audio.createGain();

    oscilador.type = tipo;
    oscilador.frequency.setValueAtTime(frecuencia, inicio);

    ganancia.gain.setValueAtTime(0.0001, inicio);
    ganancia.gain.exponentialRampToValueAtTime(
      volumen,
      inicio + 0.015
    );

    ganancia.gain.exponentialRampToValueAtTime(
      0.0001,
      inicio + duracion
    );

    oscilador.connect(ganancia);
    ganancia.connect(this.audio.destination);

    oscilador.start(inicio);
    oscilador.stop(inicio + duracion + 0.02);
  }

  // VIBRACIÓN
  private vibrar(patron: number[]): void {
    if (!this.vibracionActiva || typeof navigator === 'undefined') {
      return;
    }

    if ('vibrate' in navigator) {
      navigator.vibrate(patron);
    }
  }

  // DETENER CARGA
  detenerProgreso(): void {
    if (this.intervalo !== undefined) {
      window.clearInterval(this.intervalo);
      this.intervalo = undefined;
    }

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(0);
    }
  }

  // DETENER SEÑALES ANTERIORES
  private prepararEstado(): void {
    this.detenerProgreso();
  }

  // REPRODUCIR FIRMA SONORA
  private async reproducirFirma(
    estado: EstadoMultimodal
  ): Promise<void> {
    const contexto = await this.iniciarAudio();

    if (!contexto) return;

    const inicio = contexto.currentTime + 0.03;

    switch (estado) {
      case 'success':
        // ÉXITO: tres tonos ascendentes
        this.reproducirTono(523, inicio, 0.20, 0.65);
        this.reproducirTono(659, inicio + 0.22, 0.20, 0.65);
        this.reproducirTono(784, inicio + 0.44, 0.35, 0.70);
        break;

      case 'error':
        // ERROR: tonos graves y disonantes
        this.reproducirTono(
          440, inicio, 0.22, 0.65, 'square'
        );

        this.reproducirTono(
          311, inicio + 0.24, 0.28, 0.70, 'sawtooth'
        );

        this.reproducirTono(
          220, inicio + 0.54, 0.35, 0.70, 'triangle'
        );
        break;

      case 'cancel':
        // CANCELACIÓN: dos tonos descendentes
        this.reproducirTono(660, inicio, 0.16, 0.60);
        this.reproducirTono(440, inicio + 0.18, 0.20, 0.60);
        break;

      case 'progress':
        // PROGRESO: dos tonos consecutivos
        this.reproducirTono(
          600, inicio, 0.12, 0.45, 'triangle'
        );

        this.reproducirTono(
          800, inicio + 0.15, 0.12, 0.50, 'triangle'
        );
        break;
    }
  }

  // TOQUE: señal corta para cualquier pulsación o selección.
  private ultimoToqueEn = 0;
  private sonidoDeAccionesActivo = false;

  async toque(): Promise<void> {
    const ahora = Date.now();
    if (ahora - this.ultimoToqueEn < 150) return;
    this.ultimoToqueEn = ahora;
    // Mientras se dicta no se emite, para no entrar en el micrófono.
    if (document.documentElement.dataset.dictating === 'true') return;

    const contexto = await this.iniciarAudio();
    if (!contexto) return;
    this.reproducirTono(720, contexto.currentTime + 0.005, 0.06, 0.25, 'triangle');
  }

  // Un solo escucha en el documento cubre los controles actuales y los que se creen después.
  activarSonidoDeAcciones(): void {
    if (typeof document === 'undefined' || this.sonidoDeAccionesActivo) return;
    this.sonidoDeAccionesActivo = true;

    const accionables = 'button, a[href], summary, input[type="checkbox"], input[type="radio"], input[type="submit"], input[type="button"], [role="button"], [role="tab"], [role="menuitem"]';
    document.addEventListener('click', (evento) => {
      const control = evento.target instanceof Element ? evento.target.closest(accionables) : null;
      if (control && control.getAttribute('aria-disabled') !== 'true') void this.toque();
    }, true);
    document.addEventListener('change', (evento) => {
      if (evento.target instanceof Element && evento.target.matches('select, input[type="file"], input[type="range"]')) void this.toque();
    }, true);
    // Envíos con la tecla Enter, que no pasan por un clic.
    document.addEventListener('submit', () => void this.toque(), true);
  }

  // ÉXITO
  async exito(): Promise<void> {
    if (!this.debeEmitirFirma('success')) return;
    this.prepararEstado();

    this.vibrar([40, 40, 40]);

    await this.reproducirFirma('success');
  }

  // ERROR
  async error(): Promise<void> {
    if (!this.debeEmitirFirma('error')) return;
    this.prepararEstado();

    this.vibrar([100, 50, 100, 50, 100]);

    await this.reproducirFirma('error');
  }

  // CANCELACIÓN
  async cancelar(): Promise<void> {
    if (!this.debeEmitirFirma('cancel')) return;
    this.prepararEstado();

    this.vibrar([70]);

    await this.reproducirFirma('cancel');
  }

  // INICIAR PROGRESO
  async progresoIniciar(): Promise<void> {
    this.detenerProgreso();

    await this.reproducirFirma('progress');
    this.vibrar([25]);

    this.intervalo = window.setInterval(() => {
      void this.reproducirFirma('progress');
      this.vibrar([25]);
    }, 400);
  }

  // CONSULTAR CONFIGURACIONES
  obtenerConfiguracion() {
    return {
      sonido: this.sonidoActivo,
      vibracion: this.vibracionActiva,
      voz: this.respuestaVozActiva
    };
  }
}

// INSTANCIA ÚNICA PARA TODO CHATMOD
export const multimodalFeedback = new MultimodalFeedbackService();
