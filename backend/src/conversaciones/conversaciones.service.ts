import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { eliminarArchivosSubidos } from '../common/upload-cleanup';

@Injectable()
export class ConversacionesService {
  constructor(private readonly prisma: PrismaService) {}

  private convertirId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException('El ID proporcionado no es válido');
    }

    return BigInt(id);
  }

  // ==========================================
  // VERIFICAR QUE DOS USUARIOS SEAN CONTACTOS
  // ==========================================
  private async sonContactos(
    usuarioId: bigint,
    contactoId: bigint,
  ): Promise<boolean> {
    const solicitud = await this.prisma.solicitudes_contacto.findFirst({
      where: {
        estado: 'aceptada',
        OR: [
          {
            remitente_id: usuarioId,
            destinatario_id: contactoId,
          },
          {
            remitente_id: contactoId,
            destinatario_id: usuarioId,
          },
        ],
      },
    });

    return Boolean(solicitud);
  }

  // ==========================================
  // VERIFICAR BLOQUEOS
  // ==========================================
  private async existeBloqueo(
    usuarioId: bigint,
    contactoId: bigint,
  ): Promise<boolean> {
    const bloqueo = await this.prisma.bloqueos.findFirst({
      where: {
        OR: [
          {
            usuario_id: usuarioId,
            bloqueado_id: contactoId,
          },
          {
            usuario_id: contactoId,
            bloqueado_id: usuarioId,
          },
        ],
      },
    });

    return Boolean(bloqueo);
  }

  // ==========================================
  // CREAR CONVERSACIÓN INDIVIDUAL
  // ==========================================
  async crearIndividual(
    usuarioId: string,
    contactoId: string,
  ) {
    const usuario = this.convertirId(usuarioId);
    const contacto = this.convertirId(contactoId);

    if (usuario === contacto) {
      throw new BadRequestException(
        'No puedes crear una conversación contigo mismo',
      );
    }

    const usuarioContacto = await this.prisma.usuarios.findUnique({
      where: { id: contacto },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        estado: true,
      },
    });

    if (!usuarioContacto || usuarioContacto.estado !== 'activo') {
      throw new NotFoundException('Contacto no encontrado');
    }

    if (!(await this.sonContactos(usuario, contacto))) {
      throw new ForbiddenException(
        'Solo puedes iniciar conversaciones con contactos aceptados',
      );
    }

    if (await this.existeBloqueo(usuario, contacto)) {
      throw new ForbiddenException(
        'No puedes conversar con este usuario',
      );
    }

    // Buscar una conversación individual existente.
    const conversacionesExistentes =
      await this.prisma.conversaciones.findMany({
        where: {
          tipo: 'individual',
          participantes_conversacion: {
            some: {
              usuario_id: usuario,
              retirado_en: null,
            },
          },
          AND: [
            {
              participantes_conversacion: {
                some: {
                  usuario_id: contacto,
                  retirado_en: null,
                },
              },
            },
          ],
        },
        include: {
          participantes_conversacion: {
            where: {
              retirado_en: null,
            },
          },
        },
      });

    const existente = conversacionesExistentes.find(
      (conversacion) =>
        conversacion.participantes_conversacion.length === 2,
    );

    if (existente) {
      return {
        mensaje: 'La conversación ya existe',
        conversacion: {
          id: existente.id.toString(),
          tipo: existente.tipo,
          creado_en: existente.creado_en,
        },
      };
    }

    const conversacion = await this.prisma.conversaciones.create({
      data: {
        tipo: 'individual',
        creado_por: usuario,
        participantes_conversacion: {
          create: [
            {
              usuario_id: usuario,
              rol: 'propietario',
            },
            {
              usuario_id: contacto,
              rol: 'miembro',
            },
          ],
        },
      },
    });

    return {
      mensaje: 'Conversación individual creada correctamente',
      conversacion: {
        id: conversacion.id.toString(),
        tipo: conversacion.tipo,
        creado_en: conversacion.creado_en,
        contacto: {
          id: usuarioContacto.id.toString(),
          nombre_completo: usuarioContacto.nombre_completo,
          nombre_usuario: usuarioContacto.nombre_usuario,
        },
      },
    };
  }

  private async comprobarAdministradorGrupo(
    usuarioId: bigint,
    conversacionId: bigint,
  ) {
    const participante = await this.prisma.participantes_conversacion.findUnique({
      where: {
        conversacion_id_usuario_id: {
          conversacion_id: conversacionId,
          usuario_id: usuarioId,
        },
      },
      include: { conversaciones: { select: { tipo: true } } },
    });

    if (
      !participante ||
      participante.retirado_en !== null ||
      participante.conversaciones.tipo !== 'grupal'
    ) {
      throw new ForbiddenException('No tienes acceso para administrar este grupo');
    }

    // El permiso puede_invitar solo habilita incorporar personas; no concede
    // facultades para renombrar el grupo, retirar miembros o cambiar permisos.
    if (participante.rol !== 'propietario' && participante.rol !== 'administrador') {
      throw new ForbiddenException('Solo el propietario o un administrador puede administrar este grupo');
    }

    return participante;
  }

  private async comprobarPuedeInvitarGrupo(
    usuarioId: bigint,
    conversacionId: bigint,
  ) {
    const participante = await this.prisma.participantes_conversacion.findUnique({
      where: {
        conversacion_id_usuario_id: {
          conversacion_id: conversacionId,
          usuario_id: usuarioId,
        },
      },
      include: { conversaciones: { select: { tipo: true } } },
    });

    if (
      !participante ||
      participante.retirado_en !== null ||
      participante.conversaciones.tipo !== 'grupal' ||
      (participante.rol !== 'propietario' && participante.rol !== 'administrador' && !participante.puede_invitar)
    ) {
      throw new ForbiddenException('No tienes permisos para añadir participantes a este grupo');
    }
    return participante;
  }

  // ==========================================
  // CREAR CONVERSACIÓN GRUPAL
  // ==========================================
  async crearGrupal(
    usuarioId: string,
    datos: {
      nombre: string;
      descripcion?: string;
      participantesIds?: string[];
    },
  ) {
    const creador = this.convertirId(usuarioId);

    const idsParticipantes = (datos.participantesIds ?? []).map(
      (id) => this.convertirId(id),
    );

    if (idsParticipantes.includes(creador)) {
      throw new BadRequestException(
        'No incluyas tu propio ID en la lista de participantes',
      );
    }

    const idsUnicos = [...new Set(idsParticipantes.map(String))];

    if (idsUnicos.length !== idsParticipantes.length) {
      throw new BadRequestException(
        'No puedes agregar participantes duplicados',
      );
    }

    const participantes = await this.prisma.usuarios.findMany({
      where: {
        id: {
          in: idsParticipantes,
        },
        estado: 'activo',
      },
      select: {
        id: true,
      },
    });

    if (participantes.length !== idsParticipantes.length) {
      throw new NotFoundException(
        'Uno o más participantes no existen o no están activos',
      );
    }

    for (const participanteId of idsParticipantes) {
      if (!(await this.sonContactos(creador, participanteId))) {
        throw new ForbiddenException(
          'Solo puedes agregar a tus contactos aceptados al grupo',
        );
      }

      if (await this.existeBloqueo(creador, participanteId)) {
        throw new ForbiddenException(
          'No puedes agregar a un usuario bloqueado',
        );
      }
    }

    const conversacion = await this.prisma.conversaciones.create({
      data: {
        tipo: 'grupal',
        nombre: datos.nombre.trim(),
        descripcion: datos.descripcion?.trim() || null,
        creado_por: creador,
        participantes_conversacion: {
          create: [
            {
              usuario_id: creador,
              rol: 'propietario',
              puede_enviar_mensajes: true,
              puede_adjuntar_archivos: true,
              puede_invitar: true,
            },
            ...idsParticipantes.map((id) => ({
              usuario_id: id,
              rol: 'miembro' as const,
              puede_enviar_mensajes: true,
              puede_adjuntar_archivos: true,
              puede_invitar: false,
            })),
          ],
        },
      },
      include: {
        participantes_conversacion: {
          include: {
            usuarios: {
              select: {
                id: true,
                nombre_completo: true,
                nombre_usuario: true,
                foto_perfil: true,
              },
            },
          },
        },
      },
    });

    return {
      mensaje: 'Grupo creado correctamente',
      conversacion: {
        id: conversacion.id.toString(),
        tipo: conversacion.tipo,
        nombre: conversacion.nombre,
        descripcion: conversacion.descripcion,
        creado_en: conversacion.creado_en,
        participantes: conversacion.participantes_conversacion.map(
          (participante) => ({
            id: participante.usuarios.id.toString(),
            nombre_completo: participante.usuarios.nombre_completo,
            nombre_usuario: participante.usuarios.nombre_usuario,
            foto_perfil: participante.usuarios.foto_perfil,
            rol: participante.rol,
          }),
        ),
      },
    };
  }

  // ==========================================
  // LISTAR CONVERSACIONES DEL USUARIO
  // ==========================================
  async listar(usuarioId: string) {
    const usuario = this.convertirId(usuarioId);

    const conversaciones = await this.prisma.conversaciones.findMany({
      where: {
        participantes_conversacion: {
          some: {
            usuario_id: usuario,
            retirado_en: null,
          },
        },
      },
      include: {
        participantes_conversacion: {
          where: {
            retirado_en: null,
          },
          include: {
            usuarios: {
              select: {
                id: true,
                nombre_completo: true,
                nombre_usuario: true,
                foto_perfil: true,
              },
            },
          },
        },
        mensajes: {
          where: {
            eliminado_en: null,
          },
          orderBy: {
            creado_en: 'desc',
          },
          take: 1,
          select: {
            id: true,
            remitente_id: true,
            contenido: true,
            tipo: true,
            creado_en: true,
          },
        },
      },
      orderBy: {
        actualizado_en: 'desc',
      },
    });

    const idsConversaciones = conversaciones.map((item) => item.id);
    const noLeidos = idsConversaciones.length
      ? await this.prisma.mensaje_destinatarios.findMany({
          where: {
            destinatario_id: usuario,
            leido_en: null,
            mensajes: {
              conversacion_id: { in: idsConversaciones },
              remitente_id: { not: usuario },
              eliminado_en: null,
            },
          },
          select: {
            mensajes: { select: { conversacion_id: true } },
          },
        })
      : [];

    const conteoNoLeidos = new Map<string, number>();
    for (const fila of noLeidos) {
      const conversacionId = fila.mensajes.conversacion_id?.toString();
      if (conversacionId) {
        conteoNoLeidos.set(
          conversacionId,
          (conteoNoLeidos.get(conversacionId) ?? 0) + 1,
        );
      }
    }

    return conversaciones.map((conversacion) => ({
      id: conversacion.id.toString(),
      tipo: conversacion.tipo,
      nombre: conversacion.nombre,
      descripcion: conversacion.descripcion,
      foto: conversacion.foto,
      creado_en: conversacion.creado_en,
      no_leidos: conteoNoLeidos.get(conversacion.id.toString()) ?? 0,
      participantes: conversacion.participantes_conversacion.map(
        (participante) => ({
          id: participante.usuarios.id.toString(),
          nombre_completo: participante.usuarios.nombre_completo,
          nombre_usuario: participante.usuarios.nombre_usuario,
          foto_perfil: participante.usuarios.foto_perfil,
          rol: participante.rol,
          puede_enviar_mensajes: participante.puede_enviar_mensajes,
          puede_adjuntar_archivos: participante.puede_adjuntar_archivos,
          puede_invitar: participante.puede_invitar,
        }),
      ),
      ultimo_mensaje: conversacion.mensajes[0]
        ? {
            id: conversacion.mensajes[0].id.toString(),
            remitente_id:
              conversacion.mensajes[0].remitente_id.toString(),
            contenido: conversacion.mensajes[0].contenido,
            tipo: conversacion.mensajes[0].tipo,
            creado_en: conversacion.mensajes[0].creado_en,
          }
        : null,
    }));
  }

  // ==========================================
  // ACTUALIZAR INFORMACIÓN DEL GRUPO
  // ==========================================
  async actualizarGrupo(
    usuarioIdString: string,
    conversacionIdString: string,
    datos: { nombre?: string; descripcion?: string },
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    await this.comprobarAdministradorGrupo(usuarioId, conversacionId);

    const actualizado = await this.prisma.conversaciones.update({
      where: { id: conversacionId },
      data: {
        ...(datos.nombre !== undefined ? { nombre: datos.nombre.trim() } : {}),
        ...(datos.descripcion !== undefined ? { descripcion: datos.descripcion.trim() || null } : {}),
        actualizado_en: new Date(),
      },
    });

    return {
      id: actualizado.id.toString(),
      nombre: actualizado.nombre,
      descripcion: actualizado.descripcion,
    };
  }

  // ==========================================
  // AÑADIR PARTICIPANTES AL GRUPO
  // ==========================================
  async agregarParticipantes(
    usuarioIdString: string,
    conversacionIdString: string,
    participantesIds: string[],
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    await this.comprobarPuedeInvitarGrupo(usuarioId, conversacionId);

    const ids = participantesIds.map((id) => this.convertirId(id));
    if (ids.includes(usuarioId)) {
      throw new BadRequestException('No incluyas tu propio ID en la lista');
    }
    if (new Set(ids.map(String)).size !== ids.length) {
      throw new BadRequestException('No puedes agregar participantes duplicados');
    }

    const usuarios = await this.prisma.usuarios.findMany({
      where: { id: { in: ids }, estado: 'activo' },
      select: { id: true },
    });
    if (usuarios.length !== ids.length) {
      throw new NotFoundException('Uno o más usuarios no existen o no están activos');
    }

    for (const id of ids) {
      if (!(await this.sonContactos(usuarioId, id))) {
        throw new ForbiddenException('Solo puedes agregar contactos aceptados al grupo');
      }
      if (await this.existeBloqueo(usuarioId, id)) {
        throw new ForbiddenException('No puedes agregar a un usuario bloqueado');
      }
      const existente = await this.prisma.participantes_conversacion.findUnique({
        where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: id } },
      });
      if (existente && existente.retirado_en === null) continue;
      if (existente) {
        await this.prisma.participantes_conversacion.update({
          where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: id } },
          data: { retirado_en: null, unido_en: new Date(), rol: 'miembro', puede_enviar_mensajes: true, puede_adjuntar_archivos: true, puede_invitar: false },
        });
      } else {
        await this.prisma.participantes_conversacion.create({
          data: { conversacion_id: conversacionId, usuario_id: id, rol: 'miembro', puede_enviar_mensajes: true, puede_adjuntar_archivos: true, puede_invitar: false },
        });
      }
    }

    await this.prisma.conversaciones.update({ where: { id: conversacionId }, data: { actualizado_en: new Date() } });
    return { mensaje: 'Participantes agregados correctamente', agregados: ids.length };
  }

  // ==========================================
  // RETIRAR PARTICIPANTE DEL GRUPO
  // ==========================================
  async retirarParticipante(
    usuarioIdString: string,
    conversacionIdString: string,
    participanteIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    const participanteId = this.convertirId(participanteIdString);
    await this.comprobarAdministradorGrupo(usuarioId, conversacionId);

    const objetivo = await this.prisma.participantes_conversacion.findUnique({
      where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: participanteId } },
    });
    if (!objetivo || objetivo.retirado_en !== null) {
      throw new NotFoundException('El participante no pertenece al grupo');
    }
    if (objetivo.rol === 'propietario') {
      throw new ForbiddenException('No se puede retirar al propietario del grupo');
    }
    if (usuarioId !== participanteId && objetivo.rol === 'administrador' && usuarioIdString !== participanteIdString) {
      const actor = await this.prisma.participantes_conversacion.findUnique({
        where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: usuarioId } },
      });
      if (actor?.rol !== 'propietario') {
        throw new ForbiddenException('Solo el propietario puede retirar a otro administrador');
      }
    }

    await this.prisma.participantes_conversacion.update({
      where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: participanteId } },
      data: { retirado_en: new Date() },
    });
    return { mensaje: 'Participante retirado correctamente' };
  }

  // ==========================================
  // CONFIGURAR PERMISOS DE PARTICIPANTE
  // ==========================================
  async actualizarPermisosParticipante(
    usuarioIdString: string,
    conversacionIdString: string,
    participanteIdString: string,
    datos: { puedeEnviarMensajes?: boolean; puedeAdjuntarArchivos?: boolean; puedeInvitar?: boolean },
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    const participanteId = this.convertirId(participanteIdString);
    const actor = await this.comprobarAdministradorGrupo(usuarioId, conversacionId);

    const objetivo = await this.prisma.participantes_conversacion.findUnique({
      where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: participanteId } },
    });
    if (!objetivo || objetivo.retirado_en !== null) {
      throw new NotFoundException('El participante no pertenece al grupo');
    }
    if (objetivo.rol === 'propietario' || (objetivo.rol === 'administrador' && actor.rol !== 'propietario')) {
      throw new ForbiddenException('No puedes modificar los permisos de este participante');
    }

    const actualizado = await this.prisma.participantes_conversacion.update({
      where: { conversacion_id_usuario_id: { conversacion_id: conversacionId, usuario_id: participanteId } },
      data: {
        ...(datos.puedeEnviarMensajes !== undefined ? { puede_enviar_mensajes: datos.puedeEnviarMensajes } : {}),
        ...(datos.puedeAdjuntarArchivos !== undefined ? { puede_adjuntar_archivos: datos.puedeAdjuntarArchivos } : {}),
        ...(datos.puedeInvitar !== undefined ? { puede_invitar: datos.puedeInvitar } : {}),
      },
    });
    return {
      usuarioId: actualizado.usuario_id.toString(),
      puedeEnviarMensajes: actualizado.puede_enviar_mensajes,
      puedeAdjuntarArchivos: actualizado.puede_adjuntar_archivos,
      puedeInvitar: actualizado.puede_invitar,
    };
  }

  // ==========================================
  // BUSCAR CONVERSACIONES Y MENSAJES
  // ==========================================
  async buscar(usuarioId: string, busqueda: string) {
    const termino = busqueda.trim();
    if (!termino) return this.listar(usuarioId);

    const conversaciones = await this.listar(usuarioId);
    if (conversaciones.length === 0) return [];

    const ids = conversaciones.map((item) => this.convertirId(item.id));
    const coincidencias = await this.prisma.mensajes.findMany({
      where: {
        conversacion_id: { in: ids },
        eliminado_en: null,
        contenido: { contains: termino },
      },
      select: { conversacion_id: true },
      distinct: ['conversacion_id'],
    });

    const idsConMensaje = new Set(
      coincidencias
        .map((item) => item.conversacion_id?.toString())
        .filter((item): item is string => Boolean(item)),
    );
    const consulta = termino.toLocaleLowerCase('es');

    return conversaciones.filter((item) => {
      const nombre = `${item.nombre ?? ''} ${item.descripcion ?? ''} ${item.participantes
        .map((participante) => `${participante.nombre_completo} ${participante.nombre_usuario}`)
        .join(' ')}`.toLocaleLowerCase('es');
      return nombre.includes(consulta) || idsConMensaje.has(item.id);
    });
  }

  // ==========================================
  // CONSULTAR DETALLE DE CONVERSACIÓN
  // ==========================================
  async obtenerPorId(
    usuarioId: string,
    conversacionId: string,
  ) {
    const usuario = this.convertirId(usuarioId);
    const id = this.convertirId(conversacionId);

    const conversacion = await this.prisma.conversaciones.findFirst({
      where: {
        id,
        participantes_conversacion: {
          some: {
            usuario_id: usuario,
            retirado_en: null,
          },
        },
      },
      include: {
        participantes_conversacion: {
          where: {
            retirado_en: null,
          },
          include: {
            usuarios: {
              select: {
                id: true,
                nombre_completo: true,
                nombre_usuario: true,
                foto_perfil: true,
              },
            },
          },
        },
      },
    });

    if (!conversacion) {
      throw new NotFoundException(
        'Conversación no encontrada o no tienes acceso',
      );
    }

    return {
      id: conversacion.id.toString(),
      tipo: conversacion.tipo,
      nombre: conversacion.nombre,
      descripcion: conversacion.descripcion,
      foto: conversacion.foto,
      creado_en: conversacion.creado_en,
      actualizado_en: conversacion.actualizado_en,
      participantes: conversacion.participantes_conversacion.map(
        (participante) => ({
          id: participante.usuarios.id.toString(),
          nombre_completo: participante.usuarios.nombre_completo,
          nombre_usuario: participante.usuarios.nombre_usuario,
          foto_perfil: participante.usuarios.foto_perfil,
          rol: participante.rol,
          puede_enviar_mensajes: participante.puede_enviar_mensajes,
          puede_adjuntar_archivos: participante.puede_adjuntar_archivos,
          puede_invitar: participante.puede_invitar,
          unido_en: participante.unido_en,
        }),
      ),
    };
  }

  /** Elimina permanentemente un grupo. Solo su propietario puede hacerlo. */
  async eliminarGrupo(usuarioIdString: string, conversacionIdString: string) {
    const usuarioId = this.convertirId(usuarioIdString);
    const conversacionId = this.convertirId(conversacionIdString);
    const actor = await this.comprobarAdministradorGrupo(usuarioId, conversacionId);

    if (actor.rol !== 'propietario') {
      throw new ForbiddenException('Solo el propietario puede eliminar el grupo');
    }

    const conversacion = await this.prisma.conversaciones.findUnique({
      where: { id: conversacionId },
      include: {
        mensajes: {
          select: {
            id: true,
            archivos_adjuntos: { select: { ruta_archivo: true } },
          },
        },
      },
    });

    if (!conversacion || conversacion.tipo !== 'grupal') {
      throw new NotFoundException('Grupo no encontrado');
    }

    const idsMensajes = conversacion.mensajes.map((mensaje) => mensaje.id);
    const rutasArchivos = conversacion.mensajes.flatMap((mensaje) =>
      mensaje.archivos_adjuntos.map((archivo) => archivo.ruta_archivo),
    );

    await this.prisma.$transaction(async (tx) => {
      // reportes mantiene su evidencia y descripción, pero deja de apuntar a
      // mensajes que serán eliminados por la cascada de la conversación.
      if (idsMensajes.length) {
        await tx.reportes.updateMany({
          where: { mensaje_reportado_id: { in: idsMensajes } },
          data: { mensaje_reportado_id: null },
        });
      }
      await tx.conversaciones.delete({ where: { id: conversacionId } });
    });

    eliminarArchivosSubidos(rutasArchivos);
    return { mensaje: 'Grupo eliminado correctamente', id: conversacionId.toString() };
  }

}