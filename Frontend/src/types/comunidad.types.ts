export type PrivacidadComunidad = 'publica' | 'privada';
export type RolComunidad = 'propietario' | 'administrador' | 'miembro';
export type TipoCanal = 'texto' | 'anuncios';

export interface Comunidad {
  id: string;
  nombre: string;
  descripcion: string | null;
  imagen: string | null;
  categoria: string | null;
  privacidad: PrivacidadComunidad;
  creadorId: string;
  totalMiembros: number;
  totalCanales: number;
  creadoEn: string | null;
  rol?: RolComunidad;
}

export interface MiembroComunidad {
  usuario: {
    id: string;
    nombre: string;
    nombreUsuario: string;
    fotoPerfil: string | null;
  };
  rol: RolComunidad;
  unidoEn: string | null;
}

export interface SolicitudComunidad {
  usuario: {
    id: string;
    nombre: string;
    nombreUsuario: string;
    fotoPerfil: string | null;
  };
  creadoEn: string | null;
}

export interface CanalComunidad {
  id: string;
  comunidadId: string;
  nombre: string;
  descripcion: string | null;
  tipo: TipoCanal;
  orden: number;
  creadoPor: string;
}

export interface PermisosCanal {
  rol: RolComunidad;
  puedeVer: boolean;
  puedeEscribir: boolean;
  puedeAdjuntar: boolean;
  puedeAdministrar: boolean;
}

export interface ArchivoCanal {
  id: string;
  nombreOriginal: string;
  tipoMime: string;
  tamanoBytes: string;
}

export interface MensajeCanal {
  id: string;
  conversacionId?: string | null;
  canalId: string | null;
  remitenteId: string;
  contenido: string | null;
  tipo: string;
  creadoEn: string | null;
  editadoEn?: string | null;
  archivos?: ArchivoCanal[];
}

export interface UsuarioEncontrado {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  foto_perfil: string | null;
  biografia?: string | null;
}
