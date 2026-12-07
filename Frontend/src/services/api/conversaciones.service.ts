
import { apiService } from "./api.service";

import type {
  Conversacion,
  CrearConversacionIndividualResponse,
  CrearConversacionGrupalRequest,
  CrearConversacionGrupalResponse,
} from "../../types/conversacion.types";

class ConversacionesService {
  listar(): Promise<Conversacion[]> {
    return apiService.get<Conversacion[]>("/conversaciones");
  }

  crearGrupal(datos: CrearConversacionGrupalRequest): Promise<CrearConversacionGrupalResponse> {
    return apiService.post<CrearConversacionGrupalResponse>("/conversaciones/grupal", datos);
  }

  eliminarGrupo(id: string): Promise<{ mensaje: string; id: string }> {
    return apiService.delete(`/conversaciones/${encodeURIComponent(id)}`);
  }

  actualizarGrupo(
    id: string,
    datos: { nombre?: string; descripcion?: string },
  ): Promise<{ id: string; nombre: string | null; descripcion: string | null }> {
    return apiService.patch(`/conversaciones/${encodeURIComponent(id)}`, datos);
  }

  agregarParticipantes(id: string, participantesIds: string[]): Promise<{ mensaje: string; agregados: number }> {
    return apiService.post(`/conversaciones/${encodeURIComponent(id)}/participantes`, { participantesIds });
  }

  retirarParticipante(id: string, usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.delete(`/conversaciones/${encodeURIComponent(id)}/participantes/${encodeURIComponent(usuarioId)}`);
  }

  actualizarPermisosParticipante(
    id: string,
    usuarioId: string,
    datos: { puedeEnviarMensajes?: boolean; puedeAdjuntarArchivos?: boolean; puedeInvitar?: boolean },
  ): Promise<unknown> {
    return apiService.patch(
      `/conversaciones/${encodeURIComponent(id)}/participantes/${encodeURIComponent(usuarioId)}/permisos`,
      datos,
    );
  }

  buscar(termino: string): Promise<Conversacion[]> {
    return apiService.get<Conversacion[]>(
      `/conversaciones/buscar?q=${encodeURIComponent(termino.trim())}`
    );
  }

  obtenerPorId(id: string): Promise<Conversacion> {
    return apiService.get<Conversacion>(
      `/conversaciones/${encodeURIComponent(id)}`
    );
  }

  crearIndividual(
    contactoId: string
  ): Promise<CrearConversacionIndividualResponse> {
    return apiService.post<CrearConversacionIndividualResponse>(
      "/conversaciones/individual",
      { contactoId }
    );
  }
}

export const conversacionesService = new ConversacionesService();
