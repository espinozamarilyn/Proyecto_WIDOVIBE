import { Injectable, Logger } from '@nestjs/common';
import { eventos_sistema_categoria, eventos_sistema_nivel } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface EventoSistemaInput {
  categoria: eventos_sistema_categoria;
  nivel?: eventos_sistema_nivel;
  origen: string;
  codigo: string;
  detalle?: string;
  usuarioId?: string | null;
}

@Injectable()
export class EventosSistemaService {
  private readonly logger = new Logger(EventosSistemaService.name);
  private ultimaLimpieza = 0;
  private readonly intervaloLimpiezaMs = 24 * 60 * 60 * 1000;
  private readonly retencionDias = 90;

  constructor(private readonly prisma: PrismaService) {}

  private async limpiarEventosAntiguos(): Promise<void> {
    const ahora = Date.now();
    if (ahora - this.ultimaLimpieza < this.intervaloLimpiezaMs) return;
    this.ultimaLimpieza = ahora;
    const fechaLimite = new Date(ahora - this.retencionDias * 24 * 60 * 60 * 1000);
    try {
      await this.prisma.eventos_sistema.deleteMany({ where: { creado_en: { lt: fechaLimite } } });
    } catch {
      this.logger.warn('No se pudo aplicar la retención de eventos del sistema.');
    }
  }

  async registrar(evento: EventoSistemaInput): Promise<void> {
    try {
      const usuarioId = evento.usuarioId && /^[1-9]\d*$/.test(evento.usuarioId)
        ? BigInt(evento.usuarioId)
        : null;

      // No se guardan cuerpos HTTP, tokens, contraseñas ni contenidos de mensajes.
      await this.prisma.eventos_sistema.create({
        data: {
          categoria: evento.categoria,
          nivel: evento.nivel ?? 'info',
          origen: evento.origen.slice(0, 80),
          codigo: evento.codigo.slice(0, 80),
          detalle: evento.detalle?.replace(/[\r\n\t]+/g, ' ').slice(0, 500) ?? null,
          usuario_id: usuarioId,
        },
      });
      await this.limpiarEventosAntiguos();
    } catch (error) {
      this.logger.warn('No se pudo guardar un evento de telemetría.');
    }
  }
}
