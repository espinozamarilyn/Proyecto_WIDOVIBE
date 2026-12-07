export interface ArchivoEnMensaje {
  id: string;
  nombreOriginal: string;
  tipoMime: string;
  tamanoBytes: string;
}

export interface Mensaje {
  id: string;
  conversacionId: string | null;
  canalId?: string | null;
  remitenteId: string;
  contenido: string | null;
  tipo: string;
  creadoEn: string | null;
  editadoEn?: string | null;
  entregadoEn?: string | null;
  leidoEn?: string | null;
  totalDestinatarios?: number;
  totalEntregados?: number;
  totalLeidos?: number;
  archivos?: ArchivoEnMensaje[];
}

export interface EnviarMensajeRequest {
  contenido: string;
  claveIdempotencia?: string;
  tipo?: 'texto' | 'archivo';
}

export interface ActualizarEstadoMensajeResponse {
  mensajeId: string;
  estado: string;
  actualizado: boolean;
  fecha: string | null;
}
