import { apiService } from "./api.service";
import type {
  CrearMeetRoom,
  MeetContact,
  MeetRoom,
} from "../../types/meet.types";

const CODIGO_MEET = /^[A-Za-z0-9_-]{20,80}$/;

function extraerCodigo(payload: Record<string, unknown>): string {
  const candidatos = [
    payload.codigo, payload.codigo_reunion, payload.codigoSala,
    payload.code, payload.roomCode, payload.room_code,
    payload.meetCode, payload.meetingCode, payload.meeting_code,
    payload.joinCode, payload.join_code,
  ];
  const directo = candidatos.find((valor) => typeof valor === 'string' && valor.trim());
  if (typeof directo === 'string' && CODIGO_MEET.test(directo.trim())) return directo.trim();

  const enlace = [
    payload.enlace, payload.enlaceSala, payload.link, payload.url,
    payload.joinUrl, payload.inviteUrl,
  ].find((valor) => typeof valor === 'string' && valor.trim());
  if (typeof enlace === 'string') {
    try {
      const url = new URL(enlace, window.location.origin);
      const desdeUrl = url.searchParams.get('codigo') || url.searchParams.get('codigo_reunion') || url.searchParams.get('code') || url.searchParams.get('room') || url.searchParams.get('roomCode') || url.searchParams.get('meetingCode');
      if (desdeUrl && CODIGO_MEET.test(desdeUrl.trim())) return desdeUrl.trim();
      const segmentos = url.pathname.split('/').filter(Boolean);
      const segmento = segmentos[segmentos.length - 1] || '';
      if (CODIGO_MEET.test(segmento)) return segmento;
    } catch { /* Se informa abajo con un error de respuesta incompleta. */ }
  }
  throw new Error('El servidor no devolvió un código de reunión válido. No se abrió una sala incompleta.');
}

class MeetService {
  contactos(): Promise<MeetContact[]> {
    return apiService.get<MeetContact[]>("/meet/contactos");
  }

  private normalizarRespuesta(payload: unknown): MeetRoom {
    let candidato: unknown = payload;
    // Admite la respuesta directa de NestJS y los envoltorios usados por
    // adaptadores/proxies antiguos (data, reunion, room o sala).
    for (let profundidad = 0; profundidad < 3; profundidad += 1) {
      if (!candidato || typeof candidato !== 'object') break;
      const objeto = candidato as Record<string, unknown>;
      const anidado = objeto.reunion ?? objeto.room ?? objeto.sala ?? objeto.data;
      if (!anidado || typeof anidado !== 'object') break;
      candidato = anidado;
    }
    if (!candidato || typeof candidato !== 'object') {
      throw new Error('El servidor devolvió una respuesta de reunión no válida.');
    }
    const datos = candidato as Record<string, unknown>;
    const codigo = extraerCodigo(datos);
    const estado = datos.estado === 'finalizada' ? 'finalizada' : 'activa';
    const participantes = Array.isArray(datos.participantes) ? datos.participantes : [];
    return {
      codigo,
      nombre: typeof datos.nombre === 'string' && datos.nombre.trim() ? datos.nombre : 'Reunión de Wydovibe',
      creador_id: String(datos.creador_id ?? datos.creadorId ?? ''),
      es_anfitrion: Boolean(datos.es_anfitrion ?? datos.esAnfitrion),
      estado,
      creado_en: typeof datos.creado_en === 'string' ? datos.creado_en : null,
      participantes: participantes as MeetRoom['participantes'],
      enlace: `/app/meet/sala/?codigo=${encodeURIComponent(codigo)}`,
    };
  }

  normalizarSala(payload: unknown): MeetRoom {
    return this.normalizarRespuesta(payload);
  }

  enlaceSala(codigo: string): string {
    const limpio = codigo.trim();
    if (!CODIGO_MEET.test(limpio)) throw new Error('El código de reunión está vacío o no es válido.');
    return `/app/meet/sala/?codigo=${encodeURIComponent(limpio)}`;
  }

  async listar(): Promise<MeetRoom[]> {
    const respuesta = await apiService.get<unknown>("/meet/rooms");
    const filas = Array.isArray(respuesta) ? respuesta : [];
    return filas.map((fila) => this.normalizarRespuesta(fila));
  }

  async crear(datos: CrearMeetRoom): Promise<MeetRoom> {
    const respuesta = await apiService.post<unknown>("/meet/rooms", datos);
    return this.normalizarRespuesta(respuesta);
  }

  async obtener(codigo: string): Promise<MeetRoom> {
    const limpio = codigo.trim();
    if (!CODIGO_MEET.test(limpio)) throw new Error('El enlace no contiene un código de reunión válido.');
    const respuesta = await apiService.get<unknown>(`/meet/rooms/${encodeURIComponent(limpio)}`);
    return this.normalizarRespuesta(respuesta);
  }

  async invitar(codigo: string, invitadosIds: string[]): Promise<MeetRoom> {
    const limpio = codigo.trim();
    if (!CODIGO_MEET.test(limpio)) throw new Error('No se pudo identificar la reunión para enviar invitaciones.');
    const respuesta = await apiService.post<unknown>(`/meet/rooms/${encodeURIComponent(limpio)}/invite`, { invitadosIds });
    return this.normalizarRespuesta(respuesta);
  }

  salir(codigo: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      `/meet/rooms/${encodeURIComponent(codigo)}/leave`,
    );
  }

  finalizar(codigo: string): Promise<{ mensaje: string }> {
    return apiService.post<{ mensaje: string }>(
      `/meet/rooms/${encodeURIComponent(codigo)}/end`,
    );
  }
}

export const meetService = new MeetService();
