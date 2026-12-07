import { apiService } from './api.service';
import type {
  CanalComunidad,
  MensajeCanal,
  PermisosCanal,
  RolComunidad,
  TipoCanal,
} from '../../types/comunidad.types';

export interface CrearCanalRequest {
  nombre: string;
  descripcion?: string;
  tipo: TipoCanal;
  orden?: number;
}

export type ActualizarCanalRequest = Partial<CrearCanalRequest>;

export interface ActualizarPermisosRequest {
  rol: RolComunidad;
  puedeVer: boolean;
  puedeEscribir: boolean;
  puedeAdjuntar: boolean;
  puedeAdministrar: boolean;
}

class CanalesService {
  listar(comunidadId: string): Promise<CanalComunidad[]> {
    return apiService.get<CanalComunidad[]>(`/canales/comunidad/${encodeURIComponent(comunidadId)}`);
  }

  obtener(id: string): Promise<CanalComunidad> {
    return apiService.get<CanalComunidad>(`/canales/${encodeURIComponent(id)}`);
  }

  crear(comunidadId: string, datos: CrearCanalRequest): Promise<CanalComunidad> {
    return apiService.post<CanalComunidad>(`/canales/comunidad/${encodeURIComponent(comunidadId)}`, datos);
  }

  actualizar(id: string, datos: ActualizarCanalRequest): Promise<CanalComunidad> {
    return apiService.patch<CanalComunidad>(`/canales/${encodeURIComponent(id)}`, datos);
  }

  eliminar(id: string): Promise<{ mensaje: string }> {
    return apiService.delete(`/canales/${encodeURIComponent(id)}`);
  }

  obtenerPermisos(id: string): Promise<PermisosCanal> {
    return apiService.get<PermisosCanal>(`/canales/permisos/${encodeURIComponent(id)}`);
  }

  obtenerPermisosRol(id: string, rol: RolComunidad): Promise<PermisosCanal> {
    return apiService.get<PermisosCanal>(`/canales/permisos/${encodeURIComponent(id)}/rol/${encodeURIComponent(rol)}`);
  }

  configurarPermisos(id: string, datos: ActualizarPermisosRequest): Promise<PermisosCanal> {
    return apiService.put<PermisosCanal>(`/canales/permisos/${encodeURIComponent(id)}`, datos);
  }

  listarMensajes(id: string, limite = 50, antesDe?: string): Promise<MensajeCanal[]> {
    const parametros = new URLSearchParams({ limite: String(limite) });
    if (antesDe) parametros.set('antesDe', antesDe);
    return apiService.get<MensajeCanal[]>(`/mensajes/canal/${encodeURIComponent(id)}?${parametros.toString()}`);
  }
}

export const canalesService = new CanalesService();
