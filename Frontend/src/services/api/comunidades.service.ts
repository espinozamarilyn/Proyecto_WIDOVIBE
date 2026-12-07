import { apiService } from './api.service';
import type {
  Comunidad,
  MiembroComunidad,
  SolicitudComunidad,
  UsuarioEncontrado,
} from '../../types/comunidad.types';

export interface CrearComunidadRequest {
  nombre: string;
  descripcion?: string;
  categoria?: string;
  imagen?: string;
  privacidad: 'publica' | 'privada';
  participantesIds?: string[];
}

export type ActualizarComunidadRequest = Partial<CrearComunidadRequest>;

class ComunidadesService {
  listarMias(): Promise<Comunidad[]> {
    return apiService.get<Comunidad[]>('/comunidades/mias');
  }

  listarPublicas(): Promise<Comunidad[]> {
    return apiService.get<Comunidad[]>('/comunidades/publicas');
  }

  obtener(id: string): Promise<Comunidad> {
    return apiService.get<Comunidad>(`/comunidades/${encodeURIComponent(id)}`);
  }

  crear(datos: CrearComunidadRequest): Promise<Comunidad> {
    return apiService.post<Comunidad>('/comunidades', datos);
  }

  actualizar(id: string, datos: ActualizarComunidadRequest): Promise<Comunidad> {
    return apiService.patch<Comunidad>(`/comunidades/${encodeURIComponent(id)}`, datos);
  }

  eliminar(id: string): Promise<{ mensaje: string; id: string }> {
    return apiService.delete(`/comunidades/${encodeURIComponent(id)}`);
  }

  unirse(id: string): Promise<{ mensaje: string }> {
    return apiService.post(`/comunidades/${encodeURIComponent(id)}/unirse`);
  }

  solicitarIngreso(id: string): Promise<{ mensaje: string }> {
    return apiService.post(`/comunidades/${encodeURIComponent(id)}/solicitar-ingreso`);
  }

  listarMiembros(id: string): Promise<MiembroComunidad[]> {
    return apiService.get<MiembroComunidad[]>(`/comunidades/${encodeURIComponent(id)}/miembros`);
  }

  agregarMiembro(id: string, usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.post(`/comunidades/${encodeURIComponent(id)}/miembros`, { usuarioId });
  }

  actualizarRol(id: string, usuarioId: string, rol: 'administrador' | 'miembro') {
    return apiService.patch(
      `/comunidades/${encodeURIComponent(id)}/miembros/${encodeURIComponent(usuarioId)}/rol`,
      { rol },
    );
  }

  expulsarMiembro(id: string, usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.delete(`/comunidades/${encodeURIComponent(id)}/miembros/${encodeURIComponent(usuarioId)}`);
  }

  salir(id: string): Promise<{ mensaje: string }> {
    return apiService.delete(`/comunidades/${encodeURIComponent(id)}/salir`);
  }

  listarSolicitudes(id: string): Promise<SolicitudComunidad[]> {
    return apiService.get<SolicitudComunidad[]>(`/comunidades/${encodeURIComponent(id)}/solicitudes`);
  }

  aceptarSolicitud(id: string, usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.patch(`/comunidades/${encodeURIComponent(id)}/solicitudes/${encodeURIComponent(usuarioId)}/aceptar`);
  }

  rechazarSolicitud(id: string, usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.patch(`/comunidades/${encodeURIComponent(id)}/solicitudes/${encodeURIComponent(usuarioId)}/rechazar`);
  }

  buscarUsuarios(busqueda: string): Promise<UsuarioEncontrado[]> {
    const parametros = new URLSearchParams({ busqueda });
    return apiService.get<UsuarioEncontrado[]>(`/usuarios/buscar?${parametros.toString()}`);
  }
}

export const comunidadesService = new ComunidadesService();
