import { io, type Socket } from "socket.io-client";
import { apiService } from "./api.service";
import { meetService } from "./meet.service";
import type {
  MeetRoom,
  MeetParticipant,
  MeetSignalPayload,
} from "../../types/meet.types";

const API_URL = import.meta.env.PUBLIC_API_URL as string | undefined;

interface MeetAck {
  evento: string;
  mensaje?: string;
  reunion?: MeetRoom;
  participantes?: MeetParticipant[];
}

class MeetSocketService {
  private socket: Socket | null = null;

  async conectar(): Promise<void> {
    if (this.socket?.connected) return;
    const token = apiService.obtenerTokenGuardado();
    if (!token)
      throw new Error("Tu sesión no está activa. Inicia sesión nuevamente.");
    if (!API_URL) throw new Error("No se configuró PUBLIC_API_URL.");

    if (!this.socket) {
      const baseURL = API_URL.replace(/\/api\/?$/, "");
      this.socket = io(`${baseURL}/meet`, {
        auth: { token },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: 8,
        reconnectionDelay: 800,
        timeout: 10000,
      });
    }

    await new Promise<void>((resolve, reject) => {
      const socket = this.socket!;
      if (socket.connected) return resolve();
      let ultimoError = "";
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(
          new Error(
            ultimoError || "No se pudo conectar con el servicio de reuniones.",
          ),
        );
      }, 12000);
      const onConnect = () => {
        cleanup();
        resolve();
      };
      const onError = (error: Error) => {
        ultimoError = error.message;
      };
      const cleanup = () => {
        window.clearTimeout(timeout);
        socket.off("connect", onConnect);
        socket.off("connect_error", onError);
      };
      socket.once("connect", onConnect);
      socket.on("connect_error", onError);
      socket.connect();
    });
  }

  async unirse(
    codigo: string,
  ): Promise<{ reunion: MeetRoom; participantes: MeetParticipant[] }> {
    const codigoLimpio = typeof codigo === 'string' ? codigo.trim() : '';
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(codigoLimpio)) {
      throw new Error("No se recibió un código de reunión válido. Regresa a Meet y vuelve a abrir la sala.");
    }
    await this.conectar();
    const respuesta = await new Promise<MeetAck>((resolve, reject) => {
      this.socket!.timeout(10000).emit(
        "meet:join",
        { codigo: codigoLimpio },
        (error: Error | null, ack: MeetAck) => {
          if (error)
            return reject(
              new Error("El servidor no respondió al unirse a la reunión."),
            );
          if (!ack || ack.evento === "error")
            return reject(
              new Error(ack?.mensaje || "No se pudo entrar a la reunión."),
            );
          resolve(ack);
        },
      );
    });
    if (!respuesta.reunion)
      throw new Error("El servidor confirmó la entrada, pero no devolvió los datos de la reunión.");
    // El código enviado ya fue validado por el servidor para esta conexión.
    // Se usa como respaldo si un gateway antiguo omite el campo en el ACK.
    const payloadReunion = respuesta.reunion as MeetRoom & { codigo?: string };
    const reunion = meetService.normalizarSala({
      ...payloadReunion,
      codigo: typeof payloadReunion.codigo === 'string' && payloadReunion.codigo.trim()
        ? payloadReunion.codigo
        : codigoLimpio,
    });
    if (reunion.codigo !== codigoLimpio)
      throw new Error("El servidor devolvió un código distinto al de la sala solicitada.");
    return {
      reunion,
      participantes: respuesta.participantes ?? reunion.participantes ?? [],
    };
  }

  async salir(codigo: string): Promise<void> {
    const codigoLimpio = typeof codigo === 'string' ? codigo.trim() : '';
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(codigoLimpio)) {
      throw new Error("No se recibió el código de la reunión para registrar tu salida.");
    }
    if (!this.socket?.connected) {
      throw new Error("La conexión de Meet no está disponible.");
    }
    const respuesta = await new Promise<MeetAck>((resolve, reject) => {
      this.socket!.timeout(4000).emit(
        "meet:leave",
        { codigo: codigoLimpio },
        (error: Error | null, ack: MeetAck) => {
          if (error)
            return reject(new Error("El servidor no confirmó tu salida."));
          if (!ack || ack.evento === "error") {
            return reject(
              new Error(ack?.mensaje || "No se pudo salir de la reunión."),
            );
          }
          resolve(ack);
        },
      );
    });
    if (respuesta.evento !== "meet:left") {
      throw new Error("El servidor no confirmó tu salida de la reunión.");
    }
  }

  enviarSeñal(
    codigo: string,
    paraUsuarioId: string,
    señal: RTCSessionDescriptionInit | RTCIceCandidateInit,
  ): void {
    const codigoLimpio = typeof codigo === 'string' ? codigo.trim() : '';
    if (!this.socket?.connected || !/^[A-Za-z0-9_-]{20,80}$/.test(codigoLimpio)) return;
    this.socket.emit("meet:signal", { codigo: codigoLimpio, paraUsuarioId, señal });
  }

  on<T = unknown>(evento: string, listener: (datos: T) => void): void {
    this.socket?.on(evento, listener);
  }

  off(evento: string, listener?: (...args: any[]) => void): void {
    if (listener) this.socket?.off(evento, listener);
    else this.socket?.off(evento);
  }

  desconectar(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
  }

  estaConectado(): boolean {
    return Boolean(this.socket?.connected);
  }
}

export const meetSocketService = new MeetSocketService();
