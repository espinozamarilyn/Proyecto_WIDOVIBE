import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CanalesService } from '../canales/canales.service';
import { EnviarMensajeDto } from './dto/enviar-mensaje.dto';
import { ConfiguracionSistemaService } from '../admin/configuracion-sistema.service';

@Injectable()
export class MensajesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly canalesService: CanalesService,
    private readonly configuracionSistema: ConfiguracionSistemaService,
  ) {}

  private convertirId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException('El ID no es válido');
    }

    return BigInt(id);
  }

  private async comprobarParticipacion(
    usuarioId: bigint,
    conversacionId: bigint,
  ) {
    const participante =
      await this.prisma.participantes_conversacion.findUnique({
        where: {
          conversacion_id_usuario_id: {
            conversacion_id: conversacionId,
            usuario_id: usuarioId,
          },
        },
      });

    if (!participante || participante.retirado_en !== null) {
      throw new ForbiddenException(
        'No tienes acceso a esta conversación',
      );
    }

    return participante;
  }

  /**
   * Resuelve la conversación de un mensaje solo para participantes activos.
   * Se usa desde los enlaces de notificación; no permite enumerar conversaciones
   * a partir de un ID de mensaje ajeno.
   */
  async obtenerConversacionDeMensaje(
    usuarioIdString: string,
    mensajeIdString: string,
  ): Promise<{ conversacionId: string }> {
    const usuarioId = this.convertirId(usuarioIdString);
    const mensajeId = this.convertirId(mensajeIdString);
    const mensaje = await this.prisma.mensajes.findUnique({
      where: { id: mensajeId },
      select: { conversacion_id: true },
    });

    if (!mensaje?.conversacion_id) {
      throw new NotFoundException('No se encontró el mensaje solicitado.');
    }

    try {
      await this.comprobarParticipacion(usuarioId, mensaje.conversacion_id);
    } catch (error) {
      if (error instanceof ForbiddenException) {
        throw new NotFoundException('No se encontró el mensaje solicitado.');
      }
      throw error;
    }

    return { conversacionId: mensaje.conversacion_id.toString() };
  }

  async enviarMensaje(
    usuarioIdString: string,
    conversacionIdString: string,
    datos: EnviarMensajeDto,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);

    const participante = await this.comprobarParticipacion(
      usuarioId,
      conversacionId,
    );

    const tipoConversacion = await this.prisma.conversaciones.findUnique({
      where: { id: conversacionId },
      select: { tipo: true },
    });
    if (tipoConversacion?.tipo === 'individual') {
      const otrosParticipantes = await this.prisma.participantes_conversacion.findMany({
        where: {
          conversacion_id: conversacionId,
          usuario_id: { not: usuarioId },
          retirado_en: null,
        },
        select: { usuario_id: true },
      });
      const otrosIds = otrosParticipantes.map((item) => item.usuario_id);
      if (otrosIds.length > 0) {
        const bloqueo = await this.prisma.bloqueos.findFirst({
          where: {
            OR: [
              { usuario_id: usuarioId, bloqueado_id: { in: otrosIds } },
              { usuario_id: { in: otrosIds }, bloqueado_id: usuarioId },
            ],
          },
        });
        if (bloqueo) {
          throw new ForbiddenException('No puedes enviar mensajes porque existe un bloqueo entre los participantes.');
        }
      }
    }

    if (!participante.puede_enviar_mensajes) {
      throw new ForbiddenException(
        'No tienes permiso para enviar mensajes',
      );
    }

    const contenido = datos.contenido.trim();

    if (!contenido) {
      throw new BadRequestException(
        'El mensaje no puede estar vacío',
      );
    }

    if (datos.claveIdempotencia) {
      const mensajeExistente = await this.prisma.mensajes.findFirst({
        where: {
          remitente_id: usuarioId,
          clave_idempotencia: datos.claveIdempotencia,
        },
        select: {
          id: true,
          conversacion_id: true,
          canal_id: true,
          remitente_id: true,
          contenido: true,
          tipo: true,
          creado_en: true,
        },
      });

      if (mensajeExistente) {
        if (
          mensajeExistente.conversacion_id !== conversacionId ||
          mensajeExistente.contenido !== contenido ||
          mensajeExistente.tipo !== (datos.tipo ?? 'texto')
        ) {
          throw new BadRequestException(
            'La clave de idempotencia ya fue utilizada con otro contenido',
          );
        }

        return this.serializarMensaje(mensajeExistente);
      }
    }

    await this.configuracionSistema.comprobarLimiteMensajes(usuarioId, contenido.length);

    let resultado: {
      mensaje: {
        id: bigint;
        conversacion_id: bigint | null;
        remitente_id: bigint;
        contenido: string | null;
        tipo: string;
        creado_en: Date | null;
      };
      totalDestinatarios: number;
    };
    try {
      resultado = await this.prisma.$transaction(async (tx) => {
      const nuevoMensaje = await tx.mensajes.create({
        data: {
          conversacion_id: conversacionId,
          remitente_id: usuarioId,
          contenido,
          tipo: datos.tipo ?? 'texto',
          clave_idempotencia: datos.claveIdempotencia ?? null,
        },
        select: {
          id: true,
          conversacion_id: true,
          remitente_id: true,
          contenido: true,
          tipo: true,
          creado_en: true,
        },
      });

      const participantes =
        await tx.participantes_conversacion.findMany({
          where: {
            conversacion_id: conversacionId,
            usuario_id: { not: usuarioId },
            retirado_en: null,
          },
          select: { usuario_id: true },
        });

      if (participantes.length > 0) {
        await tx.mensaje_destinatarios.createMany({
          data: participantes.map((participante) => ({
            mensaje_id: nuevoMensaje.id,
            destinatario_id: participante.usuario_id,
          })),
        });

        const usuariosDestino = await tx.usuarios.findMany({
          where: { id: { in: participantes.map((item) => item.usuario_id) } },
          select: {
            id: true,
            configuracion_usuario: { select: { notificaciones_activadas: true } },
          },
        });
        const usuariosNotificables = usuariosDestino.filter(
          (destino) => destino.configuracion_usuario?.notificaciones_activadas !== false,
        );
        if (usuariosNotificables.length > 0) {
          await tx.notificaciones.createMany({
            data: usuariosNotificables.map((destino) => ({
              usuario_id: destino.id,
              tipo: 'mensaje',
              titulo: 'Nuevo mensaje',
              contenido: 'Tienes un mensaje nuevo en una de tus conversaciones.',
              referencia_id: nuevoMensaje.id,
              leida: false,
            })),
          });
        }
      }

      await tx.conversaciones.update({
        where: { id: conversacionId },
        data: { actualizado_en: new Date() },
      });

        return { mensaje: nuevoMensaje, totalDestinatarios: participantes.length };
      });
    } catch (error) {
      const esConflictoIdempotencia = Boolean(
        datos.claveIdempotencia &&
        error && typeof error === 'object' &&
        'code' in error && error.code === 'P2002',
      );
      if (esConflictoIdempotencia && datos.claveIdempotencia) {
        // Dos reintentos simultáneos pueden superar la consulta previa. El
        // índice único evita duplicados; en ese caso devolvemos el mensaje ya
        // persistido en lugar de convertir un reintento válido en un error.
        const existente = await this.prisma.mensajes.findFirst({
          where: {
            remitente_id: usuarioId,
            clave_idempotencia: datos.claveIdempotencia,
          },
          select: {
            id: true,
            conversacion_id: true,
            canal_id: true,
            remitente_id: true,
            contenido: true,
            tipo: true,
            creado_en: true,
          },
        });
        if (existente) {
          if (
            existente.conversacion_id !== conversacionId ||
            existente.contenido !== contenido ||
            existente.tipo !== (datos.tipo ?? 'texto')
          ) {
            throw new BadRequestException(
              'La clave de idempotencia ya fue utilizada con otro contenido',
            );
          }
          return {
            ...this.serializarMensaje(existente),
            totalDestinatarios: 0,
            totalEntregados: 0,
            totalLeidos: 0,
          };
        }
      }
      throw error;
    }

    return {
      ...this.serializarMensaje(resultado.mensaje),
      totalDestinatarios: resultado.totalDestinatarios,
      totalEntregados: 0,
      totalLeidos: 0,
    };
  }

  async obtenerParticipantesActivos(conversacionIdString: string): Promise<string[]> {
    const conversacionId = this.convertirId(conversacionIdString);
    const participantes = await this.prisma.participantes_conversacion.findMany({
      where: { conversacion_id: conversacionId, retirado_en: null },
      select: { usuario_id: true },
    });
    return participantes.map((participante) => participante.usuario_id.toString());
  }

  async validarMensajeEnConversacion(
    usuarioIdString: string,
    conversacionIdString: string,
    mensajeIdString: string,
  ): Promise<void> {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    const mensajeId = this.convertirId(mensajeIdString);
    await this.comprobarParticipacion(usuarioId, conversacionId);

    const mensaje = await this.prisma.mensajes.findFirst({
      where: {
        id: mensajeId,
        conversacion_id: conversacionId,
        eliminado_en: null,
      },
      select: { id: true },
    });

    if (!mensaje) {
      throw new NotFoundException('El mensaje no pertenece a esta conversación');
    }
  }

  async listarMensajes(
    usuarioIdString: string,
    conversacionIdString: string,
    limiteString?: string,
    antesDeString?: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);

    await this.comprobarParticipacion(usuarioId, conversacionId);

    const limite = this.validarLimite(limiteString);
    const antesDe = antesDeString ? this.convertirId(antesDeString) : undefined;

    const mensajes = await this.prisma.mensajes.findMany({
      where: {
        conversacion_id: conversacionId,
        eliminado_en: null,
        ...(antesDe ? { id: { lt: antesDe } } : {}),
      },
      orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
      take: limite,
      select: {
        id: true,
        conversacion_id: true,
        canal_id: true,
        remitente_id: true,
        contenido: true,
        tipo: true,
        creado_en: true,
        editado_en: true,
        mensaje_destinatarios: {
          select: {
            destinatario_id: true,
            entregado_en: true,
            leido_en: true,
          },
        },
        archivos_adjuntos: {
          where: { estado_validacion: 'aprobado' },
          orderBy: { creado_en: 'asc' },
          select: {
            id: true,
            nombre_original: true,
            tipo_mime: true,
            tamano_bytes: true,
            estado_validacion: true,
          },
        },
      },
    });

    return mensajes.reverse().map((mensaje) => {
      const totalDestinatarios = mensaje.mensaje_destinatarios.length;
      const totalEntregados = mensaje.mensaje_destinatarios.filter(
        (destinatario) => destinatario.entregado_en !== null,
      ).length;
      const totalLeidos = mensaje.mensaje_destinatarios.filter(
        (destinatario) => destinatario.leido_en !== null,
      ).length;
      return {
      id: mensaje.id.toString(),
      conversacionId: mensaje.conversacion_id?.toString() ?? null,
      canalId: mensaje.canal_id?.toString() ?? null,
      remitenteId: mensaje.remitente_id.toString(),
      contenido: mensaje.contenido,
      tipo: mensaje.tipo,
      creadoEn: mensaje.creado_en,
      editadoEn: mensaje.editado_en,
      entregadoEn:
        totalDestinatarios > 0 && totalEntregados === totalDestinatarios
          ? mensaje.mensaje_destinatarios.reduce<Date | null>(
              (fecha, destinatario) =>
                !fecha || (destinatario.entregado_en && destinatario.entregado_en < fecha)
                  ? destinatario.entregado_en
                  : fecha,
              null,
            )
          : null,
      leidoEn:
        totalDestinatarios > 0 && totalLeidos === totalDestinatarios
          ? mensaje.mensaje_destinatarios.reduce<Date | null>(
              (fecha, destinatario) =>
                !fecha || (destinatario.leido_en && destinatario.leido_en < fecha)
                  ? destinatario.leido_en
                  : fecha,
              null,
            )
          : null,
      totalDestinatarios,
      totalEntregados,
      totalLeidos,
      archivos: mensaje.archivos_adjuntos.map((archivo) => ({
        id: archivo.id.toString(),
        nombreOriginal: archivo.nombre_original,
        tipoMime: archivo.tipo_mime,
        tamanoBytes: archivo.tamano_bytes.toString(),
      })),
    };
    });
  }

  // Enviar un mensaje a un canal comunitario.
  async enviarMensajeCanal(
    usuarioIdString: string,
    canalIdString: string,
    datos: EnviarMensajeDto,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const canalId = this.convertirId(canalIdString);

    await this.canalesService.verificarPermiso(
      usuarioIdString,
      canalIdString,
      'puede_escribir',
    );

    const contenido = datos.contenido.trim();

    if (!contenido) {
      throw new BadRequestException(
        'El mensaje no puede estar vacío',
      );
    }

    if (datos.claveIdempotencia) {
      const existente = await this.prisma.mensajes.findFirst({
        where: {
          remitente_id: usuarioId,
          clave_idempotencia: datos.claveIdempotencia,
        },
        select: {
          id: true,
          canal_id: true,
          conversacion_id: true,
          remitente_id: true,
          contenido: true,
          tipo: true,
          creado_en: true,
        },
      });

      if (existente) {
        if (
          existente.canal_id !== canalId ||
          existente.conversacion_id !== null ||
          existente.contenido !== contenido ||
          existente.tipo !== 'texto'
        ) {
          throw new BadRequestException(
            'La clave de idempotencia ya fue utilizada con otro contenido',
          );
        }

        return this.serializarMensaje(existente);
      }
    }

    await this.configuracionSistema.comprobarLimiteMensajes(usuarioId, contenido.length);

    try {
      const mensaje = await this.prisma.mensajes.create({
        data: {
          canal_id: canalId,
          remitente_id: usuarioId,
          contenido,
          tipo: 'texto',
          clave_idempotencia: datos.claveIdempotencia ?? null,
        },
        select: {
          id: true,
          conversacion_id: true,
          canal_id: true,
          remitente_id: true,
          contenido: true,
          tipo: true,
          creado_en: true,
        },
      });
      return this.serializarMensaje(mensaje);
    } catch (error) {
      const esConflictoIdempotencia = Boolean(
        datos.claveIdempotencia && error && typeof error === 'object' &&
        'code' in error && error.code === 'P2002',
      );
      if (esConflictoIdempotencia && datos.claveIdempotencia) {
        const existente = await this.prisma.mensajes.findFirst({
          where: { remitente_id: usuarioId, clave_idempotencia: datos.claveIdempotencia },
          select: {
            id: true, conversacion_id: true, canal_id: true,
            remitente_id: true, contenido: true, tipo: true, creado_en: true,
          },
        });
        if (existente && existente.canal_id === canalId && existente.conversacion_id === null &&
            existente.contenido === contenido && existente.tipo === 'texto') {
          return this.serializarMensaje(existente);
        }
      }
      throw error;
    }
  }

  // Consultar mensajes de un canal.
  async listarMensajesCanal(
    usuarioIdString: string,
    canalIdString: string,
    limiteString?: string,
    antesDeString?: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const canalId = this.convertirId(canalIdString);
    const antesDe = antesDeString ? this.convertirId(antesDeString) : null;

    await this.canalesService.verificarPermiso(
      usuarioIdString,
      canalIdString,
      'puede_ver',
    );

    const limite = this.validarLimite(limiteString);

    const mensajes = await this.prisma.mensajes.findMany({
      where: {
        canal_id: canalId,
        eliminado_en: null,
        ...(antesDe ? { id: { lt: antesDe } } : {}),
      },
      orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
      take: limite,
      select: {
        id: true,
        canal_id: true,
        remitente_id: true,
        contenido: true,
        tipo: true,
        creado_en: true,
        editado_en: true,
        archivos_adjuntos: {
          where: { estado_validacion: 'aprobado' },
          select: {
            id: true,
            nombre_original: true,
            tipo_mime: true,
            tamano_bytes: true,
          },
        },
      },
    });

    return mensajes.reverse().map((mensaje) => ({
      id: mensaje.id.toString(),
      canalId: mensaje.canal_id?.toString() ?? null,
      remitenteId: mensaje.remitente_id.toString(),
      contenido: mensaje.contenido,
      tipo: mensaje.tipo,
      creadoEn: mensaje.creado_en,
      editadoEn: mensaje.editado_en,
      archivos: mensaje.archivos_adjuntos.map((archivo) => ({
        id: archivo.id.toString(),
        nombreOriginal: archivo.nombre_original,
        tipoMime: archivo.tipo_mime,
        tamanoBytes: archivo.tamano_bytes.toString(),
      })),
    }));
  }

  async validarMensajeEnCanal(
    usuarioIdString: string,
    canalIdString: string,
    mensajeIdString: string,
  ) {
    const canalId = this.convertirId(canalIdString);
    const mensajeId = this.convertirId(mensajeIdString);

    await this.canalesService.verificarPermiso(
      usuarioIdString,
      canalIdString,
      'puede_ver',
    );

    const mensaje = await this.prisma.mensajes.findFirst({
      where: { id: mensajeId, canal_id: canalId, eliminado_en: null },
      select: { id: true },
    });

    if (!mensaje) {
      throw new NotFoundException('El mensaje no pertenece a este canal');
    }

    return true;
  }

  private validarLimite(limiteString?: string): number {
    const limite = limiteString ? Number(limiteString) : 50;

    if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
      throw new BadRequestException(
        'El límite debe estar entre 1 y 100',
      );
    }

    return limite;
  }

  async marcarEntregado(
    usuarioIdString: string,
    conversacionIdString: string,
    mensajeIdString: string,
  ) {
    return this.actualizarEstadoDestinatario(
      usuarioIdString,
      conversacionIdString,
      mensajeIdString,
      'entregado',
    );
  }

  async marcarLeido(
    usuarioIdString: string,
    conversacionIdString: string,
    mensajeIdString: string,
  ) {
    return this.actualizarEstadoDestinatario(
      usuarioIdString,
      conversacionIdString,
      mensajeIdString,
      'leido',
    );
  }

  private async actualizarEstadoDestinatario(
    usuarioIdString: string,
    conversacionIdString: string,
    mensajeIdString: string,
    estado: 'entregado' | 'leido',
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    const mensajeId = this.convertirId(mensajeIdString);

    await this.comprobarParticipacion(usuarioId, conversacionId);

    const mensaje = await this.prisma.mensajes.findFirst({
      where: {
        id: mensajeId,
        conversacion_id: conversacionId,
        eliminado_en: null,
      },
      select: {
        id: true,
        remitente_id: true,
      },
    });

    if (!mensaje) {
      throw new NotFoundException('El mensaje no existe');
    }

    if (mensaje.remitente_id === usuarioId) {
      throw new BadRequestException(
        'No puedes marcar tus propios mensajes como recibidos',
      );
    }

    const ahora = new Date();

    const actualizado =
      await this.prisma.mensaje_destinatarios.updateMany({
        where: {
          mensaje_id: mensajeId,
          destinatario_id: usuarioId,
          ...(estado === 'entregado'
            ? { entregado_en: null }
            : { leido_en: null }),
        },
        data:
          estado === 'entregado'
            ? { entregado_en: ahora }
            : {
                entregado_en: ahora,
                leido_en: ahora,
              },
      });

    return {
      mensajeId: mensajeId.toString(),
      estado,
      actualizado: actualizado.count > 0,
      fecha: ahora,
    };
  }

  private serializarMensaje(mensaje: {
    id: bigint;
    conversacion_id: bigint | null;
    canal_id?: bigint | null;
    remitente_id: bigint;
    contenido: string | null;
    tipo: string;
    creado_en: Date | null;
  }) {
    return {
      id: mensaje.id.toString(),
      conversacionId: mensaje.conversacion_id?.toString() ?? null,
      canalId: mensaje.canal_id?.toString() ?? null,
      remitenteId: mensaje.remitente_id.toString(),
      contenido: mensaje.contenido,
      tipo: mensaje.tipo,
      creadoEn: mensaje.creado_en,
      entregadoEn: null,
      leidoEn: null,
      totalDestinatarios: 0,
      totalEntregados: 0,
      totalLeidos: 0,
      archivos: [],
    };
  }
}