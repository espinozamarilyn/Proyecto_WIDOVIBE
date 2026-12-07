import { apiService } from './api.service';
import type { ConfiguracionUsuario } from '../../types/usuario.types';

export interface LimitesOperativosPublicos {
  tamanoMaximoArchivoMb: number;
  maximoCaracteresMensaje: number;
}

class ConfiguracionService {
  obtenerLimitesOperativos(): Promise<LimitesOperativosPublicos> {
    return apiService.get<LimitesOperativosPublicos>('/configuracion/limites-operativos');
  }

  obtener(): Promise<ConfiguracionUsuario> {
    return apiService.get<ConfiguracionUsuario>('/configuracion');
  }

  actualizar(datos: Partial<Omit<ConfiguracionUsuario, 'usuario_id'>>): Promise<ConfiguracionUsuario> {
    return apiService.patch<ConfiguracionUsuario>('/configuracion', datos);
  }
}

export const configuracionService = new ConfiguracionService();
