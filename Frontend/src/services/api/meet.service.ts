import { apiService } from "./api.service";
import type {
  CrearMeetRoom,
  MeetContact,
  MeetRoom,
} from "../../types/meet.types";

class MeetService {
  contactos(): Promise<MeetContact[]> {
    return apiService.get<MeetContact[]>("/meet/contactos");
  }

  listar(): Promise<MeetRoom[]> {
    return apiService.get<MeetRoom[]>("/meet/rooms");
  }

  crear(datos: CrearMeetRoom): Promise<MeetRoom> {
    return apiService.post<MeetRoom>("/meet/rooms", datos);
  }

  obtener(codigo: string): Promise<MeetRoom> {
    return apiService.get<MeetRoom>(
      `/meet/rooms/${encodeURIComponent(codigo)}`,
    );
  }

  invitar(codigo: string, invitadosIds: string[]): Promise<MeetRoom> {
    return apiService.post<MeetRoom>(
      `/meet/rooms/${encodeURIComponent(codigo)}/invite`,
      { invitadosIds },
    );
  }

  salir(codigo: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      `/meet/rooms/${encodeURIComponent(codigo)}/leave`,
    );
  }

  finalizar(codigo: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      `/meet/rooms/${encodeURIComponent(codigo)}/end`,
    );
  }
}

export const meetService = new MeetService();
