import { apiService } from './api.service';
import type { ActualizarPerfilRequest, PerfilUsuario } from '../../types/usuario.types';

class UsuariosService {
  obtenerPerfil(): Promise<PerfilUsuario> {
    return apiService.get<PerfilUsuario>('/usuarios/perfil');
  }

  obtenerPerfilPublico(usuarioId: string): Promise<{
    id: string; nombre_completo: string; nombre_usuario: string;
    foto_perfil: string | null; biografia: string | null;
  }> {
    return apiService.get(`/usuarios/${encodeURIComponent(usuarioId)}/perfil-publico`);
  }

  actualizarPerfil(datos: ActualizarPerfilRequest): Promise<PerfilUsuario> {
    return apiService.patch<PerfilUsuario>('/usuarios/perfil', datos);
  }

  async subirFoto(foto: File): Promise<PerfilUsuario> {
    const formulario = new FormData();
    formulario.append('foto', foto);
    return apiService.request<PerfilUsuario>('/usuarios/perfil/foto', {
      method: 'POST',
      body: formulario,
    });
  }

  eliminarFoto(): Promise<PerfilUsuario> {
    return apiService.delete<PerfilUsuario>('/usuarios/perfil/foto');
  }
}

export const usuariosService = new UsuariosService();
