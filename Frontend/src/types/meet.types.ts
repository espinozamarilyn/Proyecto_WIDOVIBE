export interface MeetContact {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  foto_perfil: string | null;
  ultimo_acceso?: string | null;
}

export interface MeetParticipant {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  foto_perfil: string | null;
  rol: "anfitrion" | "invitado";
  estado: "invitado" | "participando" | "salio";
}

export interface MeetRoom {
  codigo: string;
  nombre: string;
  creador_id: string;
  es_anfitrion: boolean;
  estado: "activa" | "finalizada";
  creado_en: string | null;
  participantes: MeetParticipant[];
  enlace: string;
}

export interface CrearMeetRoom {
  nombre: string;
  invitadosIds?: string[];
}

export interface MeetSignalPayload {
  codigo: string;
  desdeUsuarioId: string;
  señal: RTCSessionDescriptionInit | RTCIceCandidateInit;
}
