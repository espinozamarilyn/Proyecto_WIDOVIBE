import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';


@Injectable()
export class ContactosService {
  constructor(private readonly prisma: PrismaService) {}

  // ==========================================
  // ENVIAR SOLICITUD DE CONTACTO
  // ==========================================
  async enviarSolicitud(
    remitenteId: string,
    destinatarioId: string,
  ) {
    const remitente = BigInt(remitenteId);
    const destinatario = BigInt(destinatarioId);

    if (remitente === destinatario) {
      throw new BadRequestException(
        'No puedes enviarte una solicitud a ti mismo',
      );
    }

    const usuarioDestino = await this.prisma.usuarios.findUnique({
      where: { id: destinatario },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        estado: true,
      },
    });

    if (!usuarioDestino || usuarioDestino.estado !== 'activo') {
      throw new NotFoundException('Usuario destinatario no encontrado');
    }

    // Verificar bloqueos en ambas direcciones
    const bloqueo = await this.prisma.bloqueos.findFirst({
      where: {
        OR: [
          {
            usuario_id: remitente,
            bloqueado_id: destinatario,
          },
          {
            usuario_id: destinatario,
            bloqueado_id: remitente,
          },
        ],
      },
    });

    if (bloqueo) {
      throw new ForbiddenException(
        'No puedes enviar una solicitud a este usuario',
      );
    }

    const preferenciasDestino = await this.prisma.configuracion_usuario.findUnique({
      where: { usuario_id: destinatario },
      select: { quien_puede_contactar: true },
    });
    const politicaContacto = preferenciasDestino?.quien_puede_contactar ?? 'todos';
    if (politicaContacto === 'nadie') {
      throw new ForbiddenException('Este usuario no acepta nuevas solicitudes de contacto.');
    }
    if (politicaContacto === 'contactos') {
      const [relacionesRemitente, relacionesDestino] = await Promise.all([
        this.prisma.solicitudes_contacto.findMany({
          where: { estado: 'aceptada', OR: [{ remitente_id: remitente }, { destinatario_id: remitente }] },
          select: { remitente_id: true, destinatario_id: true },
        }),
        this.prisma.solicitudes_contacto.findMany({
          where: { estado: 'aceptada', OR: [{ remitente_id: destinatario }, { destinatario_id: destinatario }] },
          select: { remitente_id: true, destinatario_id: true },
        }),
      ]);
      const extraerContactos = (relaciones: typeof relacionesRemitente, usuarioId: bigint) =>
        new Set(relaciones.map((relacion) => relacion.remitente_id === usuarioId ? relacion.destinatario_id.toString() : relacion.remitente_id.toString()));
      const contactosRemitente = extraerContactos(relacionesRemitente, remitente);
      const contactosDestino = extraerContactos(relacionesDestino, destinatario);
      const tienenContactoEnComun = [...contactosRemitente].some((id) => contactosDestino.has(id));
      if (!tienenContactoEnComun) {
        throw new ForbiddenException('Este usuario solo acepta solicitudes de personas con al menos un contacto en común.');
      }
    }

    // Serializa las solicitudes entre el mismo par de usuarios. Se bloquean ambas
    // filas de usuarios en orden ascendente para evitar que dos peticiones inversas
    // simultáneas superen las comprobaciones de estado.
    const resultado = await this.prisma.$transaction(async (tx) => {
      const idsEnOrden = remitente < destinatario
        ? [remitente, destinatario]
        : [destinatario, remitente];
      await tx.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM usuarios WHERE id = ${idsEnOrden[0]} FOR UPDATE
      `;
      await tx.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM usuarios WHERE id = ${idsEnOrden[1]} FOR UPDATE
      `;

      const solicitudExistente = await tx.solicitudes_contacto.findUnique({
        where: {
          remitente_id_destinatario_id: {
            remitente_id: remitente,
            destinatario_id: destinatario,
          },
        },
      });
      const solicitudInversa = await tx.solicitudes_contacto.findUnique({
        where: {
          remitente_id_destinatario_id: {
            remitente_id: destinatario,
            destinatario_id: remitente,
          },
        },
      });

      if (solicitudExistente?.estado === 'aceptada' || solicitudInversa?.estado === 'aceptada') {
        throw new ConflictException('Ya son contactos');
      }
      if (solicitudExistente?.estado === 'pendiente') {
        throw new ConflictException('Ya has enviado una solicitud a este usuario');
      }
      if (solicitudInversa?.estado === 'pendiente') {
        throw new ConflictException(
          'Este usuario ya te envió una solicitud. Puedes aceptarla desde tus solicitudes recibidas',
        );
      }

      // Si existe una solicitud rechazada en sentido inverso, se reutiliza y
      // cambia su dirección. Así no se acumulan dos filas para la misma pareja.
      const rechazada = solicitudExistente ?? solicitudInversa;
      const solicitud = rechazada
        ? await tx.solicitudes_contacto.update({
            where: { id: rechazada.id },
            data: {
              remitente_id: remitente,
              destinatario_id: destinatario,
              estado: 'pendiente',
              respondido_en: null,
              creado_en: new Date(),
            },
          })
        : await tx.solicitudes_contacto.create({
            data: {
              remitente_id: remitente,
              destinatario_id: destinatario,
              estado: 'pendiente',
            },
          });

      const preferenciasNotificacion = await tx.configuracion_usuario.findUnique({
        where: { usuario_id: destinatario },
        select: { notificaciones_activadas: true },
      });
      if (preferenciasNotificacion?.notificaciones_activadas !== false) {
        await tx.notificaciones.create({
          data: {
            usuario_id: destinatario,
            tipo: 'solicitud_contacto',
            titulo: 'Nueva solicitud de contacto',
            contenido: 'Tienes una nueva solicitud de contacto',
            referencia_id: solicitud.id,
            leida: false,
          },
        });
      }

      return solicitud;
    });

    return {
      mensaje: 'Solicitud de contacto enviada correctamente',
      solicitud: {
        id: resultado.id.toString(),
        destinatario: {
          id: usuarioDestino.id.toString(),
          nombre_completo: usuarioDestino.nombre_completo,
          nombre_usuario: usuarioDestino.nombre_usuario,
        },
        estado: resultado.estado,
        creado_en: resultado.creado_en,
      },
    };
  }

  // ==========================================
  // SOLICITUDES RECIBIDAS
  // ==========================================
  async solicitudesRecibidas(usuarioId: string) {
    const solicitudes =
      await this.prisma.solicitudes_contacto.findMany({
        where: {
          destinatario_id: BigInt(usuarioId),
          estado: 'pendiente',
        },
        include: {
          usuarios_solicitudes_contacto_remitente_idTousuarios: {
            select: {
              id: true,
              nombre_completo: true,
              nombre_usuario: true,
              foto_perfil: true,
              biografia: true,
            },
          },
        },
        orderBy: {
          creado_en: 'desc',
        },
      });

    return solicitudes.map((solicitud) => {
      const remitente =
        solicitud.usuarios_solicitudes_contacto_remitente_idTousuarios;

      return {
        id: solicitud.id.toString(),
        estado: solicitud.estado,
        creado_en: solicitud.creado_en,
        usuario: {
          id: remitente.id.toString(),
          nombre_completo: remitente.nombre_completo,
          nombre_usuario: remitente.nombre_usuario,
          foto_perfil: remitente.foto_perfil,
          biografia: remitente.biografia,
        },
      };
    });
  }

  // ==========================================
  // SOLICITUDES ENVIADAS
  // ==========================================
  async solicitudesEnviadas(usuarioId: string) {
    const solicitudes =
      await this.prisma.solicitudes_contacto.findMany({
        where: {
          remitente_id: BigInt(usuarioId),
          estado: 'pendiente',
        },
        include: {
          usuarios_solicitudes_contacto_destinatario_idTousuarios: {
            select: {
              id: true,
              nombre_completo: true,
              nombre_usuario: true,
              foto_perfil: true,
            },
          },
        },
        orderBy: {
          creado_en: 'desc',
        },
      });

    return solicitudes.map((solicitud) => {
      const destinatario =
        solicitud.usuarios_solicitudes_contacto_destinatario_idTousuarios;

      return {
        id: solicitud.id.toString(),
        estado: solicitud.estado,
        creado_en: solicitud.creado_en,
        usuario: {
          id: destinatario.id.toString(),
          nombre_completo: destinatario.nombre_completo,
          nombre_usuario: destinatario.nombre_usuario,
          foto_perfil: destinatario.foto_perfil,
        },
      };
    });
  }

  // ==========================================
  // ACEPTAR SOLICITUD
  // ==========================================
  async aceptarSolicitud(
    usuarioId: string,
    solicitudId: string,
  ) {
    const id = BigInt(solicitudId);
    const usuario = BigInt(usuarioId);

    const solicitud =
      await this.prisma.solicitudes_contacto.findUnique({
        where: { id },
      });

    if (!solicitud) {
      throw new NotFoundException('Solicitud no encontrada');
    }

    if (solicitud.destinatario_id !== usuario) {
      throw new ForbiddenException(
        'No tienes permiso para aceptar esta solicitud',
      );
    }

    if (solicitud.estado !== 'pendiente') {
      throw new ConflictException(
        'Esta solicitud ya fue respondida',
      );
    }

    const bloqueo = await this.prisma.bloqueos.findFirst({
      where: {
        OR: [
          {
            usuario_id: usuario,
            bloqueado_id: solicitud.remitente_id,
          },
          {
            usuario_id: solicitud.remitente_id,
            bloqueado_id: usuario,
          },
        ],
      },
    });

    if (bloqueo) {
      throw new ForbiddenException(
        'No puedes aceptar la solicitud porque existe un bloqueo',
      );
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      const actualizacion = await tx.solicitudes_contacto.updateMany({
        where: { id, destinatario_id: usuario, estado: 'pendiente' },
        data: { estado: 'aceptada', respondido_en: new Date() },
      });
      if (actualizacion.count !== 1) {
        throw new ConflictException('Esta solicitud ya fue respondida.');
      }

      // Al aceptar un contacto se prepara también su chat individual.
      // La consulta se limita a conversaciones activas con exactamente ambos participantes.
      const existentes = await tx.conversaciones.findMany({
        where: {
          tipo: 'individual',
          AND: [
            { participantes_conversacion: { some: { usuario_id: usuario, retirado_en: null } } },
            { participantes_conversacion: { some: { usuario_id: solicitud.remitente_id, retirado_en: null } } },
          ],
        },
        include: { participantes_conversacion: { where: { retirado_en: null }, select: { usuario_id: true } } },
      });
      let conversacion = existentes.find((item) => item.participantes_conversacion.length === 2);
      if (!conversacion) {
        conversacion = await tx.conversaciones.create({
          data: {
            tipo: 'individual',
            creado_por: usuario,
            participantes_conversacion: {
              create: [
                { usuario_id: usuario, rol: 'propietario' },
                { usuario_id: solicitud.remitente_id, rol: 'miembro' },
              ],
            },
          },
          include: { participantes_conversacion: { select: { usuario_id: true } } },
        });
      }

      const preferenciasNotificacion = await tx.configuracion_usuario.findUnique({
        where: { usuario_id: solicitud.remitente_id },
        select: { notificaciones_activadas: true },
      });
      if (preferenciasNotificacion?.notificaciones_activadas !== false) {
        await tx.notificaciones.create({
          data: {
            usuario_id: solicitud.remitente_id,
            tipo: 'solicitud_contacto',
            titulo: 'Solicitud de contacto aceptada',
            contenido: 'Tu solicitud de contacto fue aceptada. Ya puedes conversar.',
            referencia_id: solicitud.id,
            leida: false,
          },
        });
      }

      return { conversacionId: conversacion.id, respondidoEn: new Date() };
    });

    return {
      mensaje: 'Solicitud aceptada correctamente',
      solicitud: {
        id: solicitud.id.toString(),
        estado: 'aceptada',
        respondido_en: resultado.respondidoEn,
        conversacion_id: resultado.conversacionId.toString(),
      },
    };
  }

  // ==========================================
  // RECHAZAR SOLICITUD
  // ==========================================
  async rechazarSolicitud(
    usuarioId: string,
    solicitudId: string,
  ) {
    const id = BigInt(solicitudId);
    const usuario = BigInt(usuarioId);

    const solicitud =
      await this.prisma.solicitudes_contacto.findUnique({
        where: { id },
      });

    if (!solicitud) {
      throw new NotFoundException('Solicitud no encontrada');
    }

    if (solicitud.destinatario_id !== usuario) {
      throw new ForbiddenException(
        'No tienes permiso para rechazar esta solicitud',
      );
    }

    if (solicitud.estado !== 'pendiente') {
      throw new ConflictException(
        'Esta solicitud ya fue respondida',
      );
    }

    const actualizada =
      await this.prisma.solicitudes_contacto.update({
        where: { id },
        data: {
          estado: 'rechazada',
          respondido_en: new Date(),
        },
      });

    return {
      mensaje: 'Solicitud rechazada correctamente',
      solicitud: {
        id: actualizada.id.toString(),
        estado: actualizada.estado,
        respondido_en: actualizada.respondido_en,
      },
    };
  }

  // ==========================================
  // LISTAR CONTACTOS ACEPTADOS
  // ==========================================
  async listarContactos(usuarioId: string) {
    const id = BigInt(usuarioId);

    const solicitudes =
      await this.prisma.solicitudes_contacto.findMany({
        where: {
          estado: 'aceptada',
          OR: [
            { remitente_id: id },
            { destinatario_id: id },
          ],
        },
        include: {
          usuarios_solicitudes_contacto_remitente_idTousuarios: {
            select: {
              id: true,
              nombre_completo: true,
              nombre_usuario: true,
              foto_perfil: true,
              biografia: true,
            },
          },
          usuarios_solicitudes_contacto_destinatario_idTousuarios: {
            select: {
              id: true,
              nombre_completo: true,
              nombre_usuario: true,
              foto_perfil: true,
              biografia: true,
            },
          },
        },
        orderBy: {
          respondido_en: 'desc',
        },
      });

    return solicitudes.map((solicitud) => {
      const contacto =
        solicitud.remitente_id === id
          ? solicitud.usuarios_solicitudes_contacto_destinatario_idTousuarios
          : solicitud.usuarios_solicitudes_contacto_remitente_idTousuarios;

      return {
        id: contacto.id.toString(),
        nombre_completo: contacto.nombre_completo,
        nombre_usuario: contacto.nombre_usuario,
        foto_perfil: contacto.foto_perfil,
        biografia: contacto.biografia,
        agregado_en: solicitud.respondido_en,
      };
    });
  }

  // ==========================================
  // ELIMINAR CONTACTO
  // ==========================================
  async eliminarContacto(
    usuarioId: string,
    contactoId: string,
  ) {
    const usuario = BigInt(usuarioId);
    const contacto = BigInt(contactoId);

    if (usuario === contacto) {
      throw new BadRequestException(
        'No puedes eliminarte a ti mismo',
      );
    }

    const solicitudes =
      await this.prisma.solicitudes_contacto.findMany({
        where: {
          estado: 'aceptada',
          OR: [
            {
              remitente_id: usuario,
              destinatario_id: contacto,
            },
            {
              remitente_id: contacto,
              destinatario_id: usuario,
            },
          ],
        },
      });

    if (solicitudes.length === 0) {
      throw new NotFoundException('El contacto no existe');
    }

    await this.prisma.solicitudes_contacto.deleteMany({
      where: {
        estado: 'aceptada',
        OR: [
          {
            remitente_id: usuario,
            destinatario_id: contacto,
          },
          {
            remitente_id: contacto,
            destinatario_id: usuario,
          },
        ],
      },
    });

    return {
      mensaje: 'Contacto eliminado correctamente',
    };
  }
}