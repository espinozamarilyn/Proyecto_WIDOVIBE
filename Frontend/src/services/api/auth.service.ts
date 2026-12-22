import { apiService } from './api.service';

import type {
  AuthResponse,
  LoginRequest,
  RegistroRequest,
  Usuario,
} from '../../types/auth.types';

class AuthService {
  private readonly usuarioKey = 'chatmod_usuario';

  async login(datos: LoginRequest): Promise<AuthResponse> {
    const respuesta = await apiService.post<AuthResponse>(
      '/auth/login',
      datos
    );

    this.guardarSesion(respuesta);

    return respuesta;
  }

  async registro(datos: RegistroRequest): Promise<AuthResponse> {
    const respuesta = await apiService.post<AuthResponse>(
      '/auth/registro',
      datos
    );

    this.guardarSesion(respuesta);

    return respuesta;
  }

  async solicitarRecuperacion(correo: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      '/auth/solicitar-recuperacion',
      { correo },
    );
  }

  async restablecerContrasena(
    token: string,
    password: string,
  ): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      '/auth/restablecer-contrasena',
      { token, password },
    );
  }

  async obtenerPerfil(): Promise<Usuario> {
    const usuario = await apiService.get<Usuario>('/auth/perfil');

    this.guardarUsuario(usuario);

    return usuario;
  }

  obtenerUsuarioGuardado(): Usuario | null {
    if (typeof localStorage === 'undefined') {
      return null;
    }

    const usuario = localStorage.getItem(this.usuarioKey);

    if (!usuario) {
      return null;
    }

    try {
      return JSON.parse(usuario) as Usuario;
    } catch {
      localStorage.removeItem(this.usuarioKey);
      return null;
    }
  }

  estaAutenticado(): boolean {
    return apiService.tieneSesion();
  }

  actualizarUsuarioGuardado(usuario: Partial<Usuario>): void {
    const actual = this.obtenerUsuarioGuardado();
    if (actual) this.guardarUsuario({ ...actual, ...usuario });
  }

  cerrarSesion(): void {
    apiService.eliminarToken();
    if (typeof localStorage !== 'undefined') localStorage.removeItem(this.usuarioKey);
  }

  async cerrarSesionRemota(): Promise<void> {
    try {
      if (apiService.tieneSesion()) await apiService.post('/auth/logout');
    } finally {
      this.cerrarSesion();
    }
  }

  private guardarSesion(respuesta: AuthResponse): void {
    apiService.guardarToken(respuesta.access_token);
    this.guardarUsuario(respuesta.usuario);
  }

  private guardarUsuario(usuario: Usuario): void {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        this.usuarioKey,
        JSON.stringify(usuario)
      );
    }
  }
}

export const authService = new AuthService();