import { io, type Socket } from 'socket.io-client';
import { apiService } from './api.service';
import type { MensajeCanal } from '../../types/comunidad.types';

interface RespuestaSocket {
  evento?: string;
  mensaje?: MensajeCanal | string;
}

interface EnviarMensajeCanal {
  canalId: string;
  contenido: string;
  claveIdempotencia?: string;
}

interface AdjuntoCanal {
  canalId: string;
  mensajeId: string;
}

class CanalesSocketService {
  private socket: Socket | null = null;
  private canalActivo: string | null = null;
  private tokenActual: string | null = null;

  conectar(): Socket {
    const token = apiService.obtenerTokenGuardado();
    if (!token) throw new Error('No existe una sesión autenticada.');

    if (this.socket && this.tokenActual === token) {
      if (!this.socket.connected && !this.socket.active) this.socket.connect();
      return this.socket;
    }

    this.desconectar();
    const apiUrl = import.meta.env.PUBLIC_API_URL;
    if (!apiUrl) throw new Error('No se configuró PUBLIC_API_URL.');

    this.tokenActual = token;
    this.socket = io(`${new URL(apiUrl).origin}/mensajes`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.5,
      timeout: 10000,
    });

    this.socket.on('connect', () => {
      if (this.canalActivo) {
        this.socket?.emit('canal:unirse', { canalId: this.canalActivo });
      }
    });
    this.socket.on('connect_error', (error) => {
      console.error('No se pudo conectar al canal:', error.message);
    });
    return this.socket;
  }

  unirse(canalId: string): void {
    if (!canalId) return;
    if (this.canalActivo && this.canalActivo !== canalId) this.salir(this.canalActivo);
    this.canalActivo = canalId;
    if (this.socket?.connected) this.socket.emit('canal:unirse', { canalId });
  }

  salir(canalId: string): void {
    if (this.canalActivo === canalId) this.canalActivo = null;
    if (this.socket?.connected) this.socket.emit('canal:salir', { canalId });
  }

  estaConectado(): boolean {
    return this.socket?.connected ?? false;
  }

  escucharMensajes(callback: (mensaje: MensajeCanal) => void): () => void {
    this.socket?.on('canal:mensaje:nuevo', callback);
    return () => this.socket?.off('canal:mensaje:nuevo', callback);
  }

  escucharAdjuntos(callback: (datos: AdjuntoCanal) => void): () => void {
    this.socket?.on('canal:mensaje:adjunto', callback);
    return () => this.socket?.off('canal:mensaje:adjunto', callback);
  }

  escucharConexion(callback: (conectado: boolean) => void): () => void {
    const conectado = () => callback(true);
    const desconectado = () => callback(false);
    this.socket?.on('connect', conectado);
    this.socket?.on('disconnect', desconectado);
    if (this.socket?.connected) callback(true);
    return () => {
      this.socket?.off('connect', conectado);
      this.socket?.off('disconnect', desconectado);
    };
  }

  enviar(datos: EnviarMensajeCanal): Promise<MensajeCanal> {
    if (!this.socket?.connected) return Promise.reject(new Error('No hay conexión en tiempo real.'));
    if (this.canalActivo !== datos.canalId) return Promise.reject(new Error('Selecciona el canal antes de enviar.'));

    return new Promise((resolve, reject) => {
      this.socket!.timeout(10000).emit(
        'canal:mensaje:enviar',
        datos,
        (error: Error | null, respuesta: RespuestaSocket) => {
          if (error) return reject(new Error('El servidor no respondió a tiempo.'));
          if (!respuesta || respuesta.evento === 'error') {
            return reject(new Error(typeof respuesta?.mensaje === 'string' ? respuesta.mensaje : 'No se pudo enviar el mensaje.'));
          }
          if (respuesta.evento !== 'canal:mensaje:enviado' || !respuesta.mensaje || typeof respuesta.mensaje === 'string') {
            return reject(new Error('El servidor devolvió una respuesta inesperada.'));
          }
          resolve(respuesta.mensaje);
        },
      );
    });
  }

  notificarAdjunto(datos: AdjuntoCanal): Promise<void> {
    if (!this.socket?.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.socket!.timeout(5000).emit('canal:mensaje:adjunto', datos, (error: Error | null, respuesta: RespuestaSocket) => {
        if (error || respuesta?.evento === 'error') {
          reject(new Error(typeof respuesta?.mensaje === 'string' ? respuesta.mensaje : 'No se pudo notificar el adjunto.'));
          return;
        }
        resolve();
      });
    });
  }

  desconectar(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.canalActivo = null;
    this.tokenActual = null;
  }
}

export const canalesSocketService = new CanalesSocketService();
