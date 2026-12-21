import { apiService } from "./api.service";

import type {
  Mensaje,
  EnviarMensajeRequest,
} from "../../types/mensaje.types";

class MensajesService {
  obtenerConversacionPorMensaje(mensajeId: string): Promise<{ conversacionId: string }> {
    return apiService.get<{ conversacionId: string }>(
      `/mensajes/referencia/${encodeURIComponent(mensajeId)}/conversacion`,
    );
  }

  listar(
    conversacionId: string,
    limite = 50,
    antesDe?: string,
  ): Promise<Mensaje[]> {
    const parametros = new URLSearchParams({ limite: String(limite) });
    if (antesDe) parametros.set("antesDe", antesDe);
    return apiService.get<Mensaje[]>(
      `/mensajes/conversacion/${encodeURIComponent(conversacionId)}?${parametros.toString()}`
    );
  }

  enviar(
    conversacionId: string,
    datos: EnviarMensajeRequest,
  ): Promise<Mensaje> {
    return apiService.post<Mensaje>(
      `/mensajes/conversacion/${encodeURIComponent(conversacionId)}`,
      datos,
    );
  }

  marcarEntregado(conversacionId: string, mensajeId: string): Promise<unknown> {
    return apiService.patch(
      `/mensajes/conversacion/${encodeURIComponent(conversacionId)}/${encodeURIComponent(mensajeId)}/entregado`,
    );
  }

  marcarLeido(conversacionId: string, mensajeId: string): Promise<unknown> {
    return apiService.patch(
      `/mensajes/conversacion/${encodeURIComponent(conversacionId)}/${encodeURIComponent(mensajeId)}/leido`,
    );
  }
}

export const mensajesService = new MensajesService();
