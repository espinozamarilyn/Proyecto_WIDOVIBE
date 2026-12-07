import { apiService } from './api.service';
import type { Notificacion } from '../../types/usuario.types';

class NotificacionesService {
  listar(): Promise<Notificacion[]> {
    return apiService.get<Notificacion[]>('/notificaciones');
  }

  async contarNoLeidas(): Promise<number> {
    const resultado = await apiService.get<{ total: number }>('/notificaciones/no-leidas/contador');
    return Number(resultado.total || 0);
  }

  marcarLeida(id: string): Promise<{ mensaje: string }> {
    return apiService.patch<{ mensaje: string }>(`/notificaciones/${encodeURIComponent(id)}/leida`);
  }

  marcarTodasLeidas(): Promise<{ mensaje: string; actualizadas: number }> {
    return apiService.patch<{ mensaje: string; actualizadas: number }>('/notificaciones/marcar-todas-leidas');
  }

  eliminar(id: string): Promise<{ mensaje: string }> {
    return apiService.delete<{ mensaje: string }>(`/notificaciones/${encodeURIComponent(id)}`);
  }
}

export const notificacionesService = new NotificacionesService();
