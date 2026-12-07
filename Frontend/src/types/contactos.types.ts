export interface UsuarioContacto {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  foto_perfil: string | null;
  biografia?: string | null;
}

export interface Contacto extends UsuarioContacto {
  agregado_en?: string | Date | null;
}

export interface SolicitudContacto {
  id: string;
  estado: string;
  creado_en: string | Date | null;
  usuario: UsuarioContacto;
}

export interface SolicitudEnviada {
  id: string;
  estado: string;
  creado_en: string | Date | null;
  usuario: UsuarioContacto;
}

export interface RespuestaSolicitud {
  mensaje: string;
  solicitud?: {
    id: string;
    estado: string;
  };
}

export interface RespuestaOperacion {
  mensaje: string;
}