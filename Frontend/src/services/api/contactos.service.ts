import { apiService } from './api.service';

import type {
  Contacto,
  SolicitudContacto,
  SolicitudEnviada,
  UsuarioContacto,
  RespuestaSolicitud,
  RespuestaOperacion
} from '../../types/contactos.types';

class ContactosService {

  async listar(): Promise<Contacto[]> {
    return apiService.get<Contacto[]>('/contactos');
  }

  async buscarUsuarios(busqueda: string): Promise<UsuarioContacto[]> {
    const termino = encodeURIComponent(busqueda.trim());

    return apiService.get<UsuarioContacto[]>(
      `/usuarios/buscar?busqueda=${termino}`
    );
  }

  async solicitudesRecibidas(): Promise<SolicitudContacto[]> {
    return apiService.get<SolicitudContacto[]>(
      '/contactos/solicitudes/recibidas'
    );
  }

  async solicitudesEnviadas(): Promise<SolicitudEnviada[]> {
    return apiService.get<SolicitudEnviada[]>(
      '/contactos/solicitudes/enviadas'
    );
  }

  async enviarSolicitud(destinatarioId: string): Promise<RespuestaSolicitud> {
    return apiService.post<RespuestaSolicitud>(
      '/contactos/solicitudes',
      { destinatarioId }
    );
  }

  async aceptarSolicitud(solicitudId: string): Promise<RespuestaSolicitud> {
    return apiService.patch<RespuestaSolicitud>(
      `/contactos/solicitudes/${solicitudId}/aceptar`
    );
  }

  async rechazarSolicitud(solicitudId: string): Promise<RespuestaSolicitud> {
    return apiService.patch<RespuestaSolicitud>(
      `/contactos/solicitudes/${solicitudId}/rechazar`
    );
  }

  async eliminarContacto(contactoId: string): Promise<RespuestaOperacion> {
    return apiService.delete<RespuestaOperacion>(
      `/contactos/${contactoId}`
    );
  }
}

export const contactosService = new ContactosService();