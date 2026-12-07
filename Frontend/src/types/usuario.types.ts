import type { Usuario } from './auth.types';

export interface PerfilUsuario extends Usuario {
  foto_perfil: string | null;
  biografia: string | null;
  estado: string;
  creado_en?: string | null;
}

export interface ActualizarPerfilRequest {
  nombre_completo?: string;
  nombre_usuario?: string;
  foto_perfil?: string | null;
  biografia?: string | null;
}

export interface ConfiguracionUsuario {
  usuario_id: string;
  privacidad_perfil: 'publico' | 'contactos' | 'privado';
  quien_puede_contactar: 'todos' | 'contactos' | 'nadie';
  mostrar_estado_conexion: boolean;
  notificaciones_activadas: boolean;
}

export interface Notificacion {
  id: string;
  usuarioId: string;
  tipo: 'mensaje' | 'solicitud_contacto' | 'solicitud_comunidad' | 'nuevo_miembro' | 'mencion' | 'sistema';
  titulo: string;
  contenido: string | null;
  referenciaId: string | null;
  leida: boolean;
  creadoEn: string | null;
}

export interface UsuarioBloqueado {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  foto_perfil: string | null;
  biografia: string | null;
  bloqueado_en: string | null;
}

export type MotivoReporte = 'spam' | 'acoso' | 'contenido_inapropiado' | 'suplantacion' | 'otro';
export type EstadoReporte = 'pendiente' | 'en_revision' | 'resuelto';

export interface Reporte {
  id: string;
  reportanteId: string;
  usuarioReportadoId: string | null;
  mensajeReportadoId: string | null;
  motivo: MotivoReporte;
  descripcion: string | null;
  estado: EstadoReporte;
  resolucion: string | null;
  revisadoPor: string | null;
  creadoEn: string | null;
  resueltoEn: string | null;
}
