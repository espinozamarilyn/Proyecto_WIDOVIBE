import { apiService } from './api.service';
import type { MotivoReporte, Reporte, UsuarioBloqueado } from '../../types/usuario.types';

class SeguridadService {
  listarBloqueados(): Promise<UsuarioBloqueado[]> {
    return apiService.get<UsuarioBloqueado[]>('/bloqueos');
  }

  bloquear(usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>('/bloqueos', { usuarioId });
  }

  desbloquear(usuarioId: string): Promise<{ mensaje: string }> {
    return apiService.delete<{ mensaje: string }>(`/bloqueos/${encodeURIComponent(usuarioId)}`);
  }

  crearReporte(datos: { usuarioReportadoId?: string; mensajeReportadoId?: string; motivo: MotivoReporte; descripcion?: string }): Promise<Reporte> {
    return apiService.post<Reporte>('/reportes', datos);
  }

  listarMisReportes(): Promise<Reporte[]> {
    return apiService.get<Reporte[]>('/reportes/mios');
  }
}

export const seguridadService = new SeguridadService();
