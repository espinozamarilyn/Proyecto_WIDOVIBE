
import { io, type Socket } from "socket.io-client";
import { apiService } from "./api.service";

import type { Mensaje } from "../../types/mensaje.types";

interface RespuestaSocket {
  evento: string;
  mensaje?: Mensaje | string;
  resultado?: unknown;
}

interface DatosEnviar {
  conversacionId: string;
  contenido: string;
  claveIdempotencia?: string;
  tipo?: 'texto' | 'archivo';
}

interface DatosLeer {
  conversacionId: string;
  mensajeId: string;
}

class SocketService {
  private socket: Socket | null = null;
  private conversacionActiva: string | null = null;
  private tokenActual: string | null = null;

  conectar(): Socket {
    if (typeof window === "undefined") {
      throw new Error("Socket.IO solo puede conectarse desde el navegador.");
    }

    const token = apiService.obtenerTokenGuardado();

    if (!token) {
      throw new Error("No existe una sesión autenticada.");
    }

    if (this.socket && this.tokenActual === token) {
      if (!this.socket.connected && !this.socket.active) {
        this.socket.connect();
      }

      return this.socket;
    }

    this.desconectar();

    const apiUrl = import.meta.env.PUBLIC_API_URL;

    if (!apiUrl) {
      throw new Error("No se configuró PUBLIC_API_URL.");
    }

    const baseUrl = new URL(apiUrl).origin;

    this.tokenActual = token;

    this.socket = io(`${baseUrl}/mensajes`, {
      auth: { token },
      transports: ["websocket", "polling"],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.5,
      timeout: 10000,
    });

    this.socket.on("connect", () => {
      console.log("Conectado al servidor de mensajes:", this.socket?.id);
    });

    this.socket.on("connect_error", (error) => {
      console.error("Error de Socket.IO:", error.message);
    });

    this.socket.on("disconnect", (motivo) => {
      console.warn("Socket.IO desconectado:", motivo);
    });

    return this.socket;
  }

  obtenerSocket(): Socket | null {
    return this.socket;
  }

  estaConectado(): boolean {
    return this.socket?.connected ?? false;
  }

  unirseConversacion(conversacionId: string): Promise<void> {
    if (!conversacionId) {
      return Promise.reject(
        new Error("El ID de la conversación es obligatorio.")
      );
    }

    this.conversacionActiva = conversacionId;

    const socket = this.socket;

    if (!socket?.connected) {
      return Promise.reject(
        new Error("No hay conexión con el servidor de mensajes.")
      );
    }

    return new Promise((resolve, reject) => {
      socket.timeout(10000).emit(
        "conversacion:unirse",
        { conversacionId },
        (
          error: Error | null,
          respuesta: RespuestaSocket
        ) => {
          if (error) {
            reject(
              new Error("No se pudo confirmar la entrada a la conversación.")
            );
            return;
          }

          if (!respuesta) {
            reject(
              new Error("El servidor no confirmó la entrada a la conversación.")
            );
            return;
          }

          if (respuesta.evento !== "conversacion:unida") {
            reject(
              new Error(
                typeof respuesta.mensaje === "string"
                  ? respuesta.mensaje
                  : "No se pudo ingresar a la conversación."
              )
            );
            return;
          }

          resolve();
        }
      );
    });
  }

  salirConversacion(conversacionId: string): void {
    if (!conversacionId) return;

    if (this.conversacionActiva === conversacionId) {
      this.conversacionActiva = null;
    }

    if (!this.socket?.connected) return;

    this.socket.emit("conversacion:salir", {
      conversacionId,
    });
  }

  async enviarMensaje(datos: DatosEnviar): Promise<Mensaje> {
    try {
      if (!this.socket?.connected) {
        throw new Error("No hay conexión con el servidor de mensajes.");
      }

      if (this.conversacionActiva !== datos.conversacionId) {
        throw new Error("Primero debes seleccionar la conversación.");
      }

      const mensaje = await new Promise<Mensaje>((resolve, reject) => {
        this.socket!.timeout(45000).emit(
          "mensaje:enviar",
          datos,
          (error: Error | null, respuesta: RespuestaSocket) => {
            if (error) {
              reject(new Error("El servidor no respondió a tiempo."));
              return;
            }

            if (!respuesta) {
              reject(new Error("El servidor no confirmó el envío."));
              return;
            }

            if (respuesta.evento === "error") {
              reject(
                new Error(
                  typeof respuesta.mensaje === "string"
                    ? respuesta.mensaje
                    : "No se pudo enviar el mensaje."
                )
              );
              return;
            }

            if (
              respuesta.evento !== "mensaje:enviado" ||
              !respuesta.mensaje ||
              typeof respuesta.mensaje === "string"
            ) {
              reject(new Error("Respuesta inesperada del servidor."));
              return;
            }

            resolve(respuesta.mensaje);
          }
        );
      });

      return mensaje;
    } catch (error) {
      throw error;
    }
  }

  marcarLeido(datos: DatosLeer): Promise<boolean> {
    if (!this.socket?.connected) return Promise.resolve(false);

    return new Promise((resolve) => {
      this.socket!.timeout(5000).emit(
        "mensaje:leido",
        datos,
        (error: Error | null, respuesta: RespuestaSocket) => {
          if (error || respuesta?.evento === "error") {
            console.error("No se pudo marcar como leído:", error?.message || respuesta?.mensaje);
            resolve(false);
            return;
          }
          resolve(respuesta?.evento === "mensaje:leido:confirmado");
        }
      );
    });
  }

  marcarEntregado(datos: DatosLeer): Promise<boolean> {
    if (!this.socket?.connected) return Promise.resolve(false);

    return new Promise((resolve) => {
      this.socket!.timeout(5000).emit(
        "mensaje:entregado",
        datos,
        (error: Error | null, respuesta: RespuestaSocket) => {
          if (error || respuesta?.evento === "error") {
            console.error("No se pudo marcar como entregado:", error?.message || respuesta?.mensaje);
            resolve(false);
            return;
          }
          resolve(respuesta?.evento === "mensaje:entregado:confirmado");
        }
      );
    });
  }

  notificarAdjunto(datos: DatosLeer): Promise<boolean> {
    if (!this.socket?.connected) return Promise.resolve(false);

    return new Promise((resolve) => {
      this.socket!.timeout(5000).emit(
        "mensaje:adjunto",
        datos,
        (error: Error | null, respuesta: RespuestaSocket) => {
          if (error || respuesta?.evento === "error") {
            console.error("No se pudo notificar el adjunto:", error?.message || respuesta?.mensaje);
            resolve(false);
            return;
          }
          resolve(respuesta?.evento === "mensaje:adjunto:confirmado");
        }
      );
    });
  }

  desconectar(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    this.conversacionActiva = null;
    this.tokenActual = null;
  }
}

export const socketService = new SocketService();
