
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { eliminarArchivosSubidos } from '../common/upload-cleanup';
import { CrearComunidadDto } from './dto/crear-comunidad.dto';
import { ActualizarComunidadDto } from './dto/actualizar-comunidad.dto';
import { AgregarMiembroDto } from './dto/agregar-miembro.dto';
import { ActualizarRolMiembroDto } from './dto/actualizar-rol-miembro.dto';

@Injectable()
export class ComunidadesService {
  constructor(private readonly prisma: PrismaService) {}

  private async registrarNotificacion(
    tx: Prisma.TransactionClient,
    usuarioId: bigint,
    tipo: 'solicitud_comunidad' | 'nuevo_miembro' | 'sistema',
    titulo: string,
    contenido: string,
    comunidadId: bigint,
  ) {
    const preferencias = await tx.configuracion_usuario.findUnique({
      where: { usuario_id: usuarioId },
      select: { notificaciones_activadas: true },
    });
    if (preferencias?.notificaciones_activadas === false) return;

    await tx.notificaciones.create({
      data: {
        usuario_id: usuarioId,
        tipo,
        titulo,
        contenido,
        referencia_id: comunidadId,
        leida: false,
      },
    });
  }

  private async notificarAdministradores(
    tx: Prisma.TransactionClient,
    comunidadId: bigint,
    tipo: 'solicitud_comunidad' | 'nuevo_miembro' | 'sistema',
    titulo: string,
    contenido: string,
  ) {
    const administradores = await tx.miembros_comunidad.findMany({
      where: {
        comunidad_id: comunidadId,
        rol: { in: ['propietario', 'administrador'] },
      },
      select: { usuario_id: true },
    });
    await Promise.all(administradores.map((miembro) =>
      this.registrarNotificacion(tx, miembro.usuario_id, tipo, titulo, contenido, comunidadId),
    ));
  }

  private convertirId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException('ID no válido');
    }

    return BigInt(id);
  }

  async crear(usuarioIdString: string, datos: CrearComunidadDto) {
    const usuarioId = this.convertirId(usuarioIdString);

    const nombre = datos.nombre.trim();

    if (!nombre) {
      throw new BadRequestException(
        'El nombre de la comunidad es obligatorio',
      );
    }

    const participantes = [...new Set((datos.participantesIds ?? []).map((id) => this.convertirId(id)))];
    if (participantes.length > 20) {
      throw new BadRequestException('Puedes invitar hasta 20 participantes al crear la comunidad');
    }
    if (participantes.some((id) => id === usuarioId)) {
      throw new BadRequestException('No necesitas invitarte: ya serás el propietario de la comunidad');
    }

    const comunidad = await this.prisma.$transaction(async (tx) => {
      if (participantes.length) {
        const usuariosActivos = await tx.usuarios.findMany({
          where: { id: { in: participantes }, estado: 'activo' },
          select: { id: true },
        });
        if (usuariosActivos.length !== participantes.length) {
          throw new NotFoundException('Uno o más participantes no existen o no están activos');
        }
      }

      const miembrosIniciales = [
        { usuario_id: usuarioId, rol: 'propietario' as const },
        ...participantes.map((id) => ({ usuario_id: id, rol: 'miembro' as const })),
      ];

      const creada = await tx.comunidades.create({
        data: {
          nombre,
          descripcion: datos.descripcion?.trim() || null,
          imagen: datos.imagen?.trim() || null,
          categoria: datos.categoria?.trim() || null,
          privacidad: datos.privacidad as any,
          creador_id: usuarioId,
          miembros_comunidad: { create: miembrosIniciales },
        },
      });

      // Cada comunidad nueva nace con un canal General para que sus
      // integrantes puedan empezar a comunicarse inmediatamente.
      await tx.canales_comunidad.create({
        data: {
          comunidad_id: creada.id,
          nombre: 'general',
          descripcion: 'Conversación general de la comunidad',
          tipo: 'texto',
          orden: 0,
          creado_por: usuarioId,
        },
      });

      await Promise.all(participantes.map((participanteId) =>
        this.registrarNotificacion(
          tx, participanteId, 'nuevo_miembro', 'Te añadieron a una comunidad',
          `Ahora formas parte de «${creada.nombre}».`, creada.id,
        ),
      ));

      return creada;
    });

    return {
      id: comunidad.id.toString(),
      nombre: comunidad.nombre,
      descripcion: comunidad.descripcion,
      imagen: comunidad.imagen,
      categoria: comunidad.categoria,
      privacidad: comunidad.privacidad,
      creadorId: comunidad.creador_id.toString(),
      totalMiembros: 1 + participantes.length,
      totalCanales: 1,
      creadoEn: comunidad.creado_en,
    };
  }

  async listarPublicas(usuarioIdString?: string) {
    const comunidades = await this.prisma.comunidades.findMany({
      where: {
        privacidad: 'publica',
      },
      include: {
        _count: {
          select: {
            miembros_comunidad: true,
            canales_comunidad: true,
          },
        },
      },
      orderBy: {
        creado_en: 'desc',
      },
    });

    return comunidades.map((comunidad) => ({
      id: comunidad.id.toString(),
      nombre: comunidad.nombre,
      descripcion: comunidad.descripcion,
      imagen: comunidad.imagen,
      categoria: comunidad.categoria,
      privacidad: comunidad.privacidad,
      creadorId: comunidad.creador_id.toString(),
      totalMiembros: comunidad._count.miembros_comunidad,
      totalCanales: comunidad._count.canales_comunidad,
      creadoEn: comunidad.creado_en,
    }));
  }

  async listarMias(usuarioIdString: string) {
    const usuarioId = this.convertirId(usuarioIdString);
    const membresias = await this.prisma.miembros_comunidad.findMany({
      where: { usuario_id: usuarioId },
      include: {
        comunidades: {
          include: {
            _count: {
              select: {
                miembros_comunidad: true,
                canales_comunidad: true,
              },
            },
          },
        },
      },
      orderBy: { unido_en: 'desc' },
    });

    return membresias.map((membresia) => ({
      id: membresia.comunidades.id.toString(),
      nombre: membresia.comunidades.nombre,
      descripcion: membresia.comunidades.descripcion,
      imagen: membresia.comunidades.imagen,
      categoria: membresia.comunidades.categoria,
      privacidad: membresia.comunidades.privacidad,
      creadorId: membresia.comunidades.creador_id.toString(),
      totalMiembros: membresia.comunidades._count.miembros_comunidad,
      totalCanales: membresia.comunidades._count.canales_comunidad,
      creadoEn: membresia.comunidades.creado_en,
      rol: membresia.rol,
      unidoEn: membresia.unido_en,
    }));
  }

  async actualizar(
    usuarioIdString: string,
    comunidadIdString: string,
    datos: ActualizarComunidadDto,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    await this.comprobarAdministracion(usuarioId, comunidadId);

    if (datos.nombre !== undefined && !datos.nombre.trim()) {
      throw new BadRequestException('El nombre no puede estar vacío');
    }

    const actualizada = await this.prisma.comunidades.update({
      where: { id: comunidadId },
      data: {
        ...(datos.nombre !== undefined ? { nombre: datos.nombre.trim() } : {}),
        ...(datos.descripcion !== undefined ? { descripcion: datos.descripcion.trim() || null } : {}),
        ...(datos.imagen !== undefined ? { imagen: datos.imagen.trim() || null } : {}),
        ...(datos.categoria !== undefined ? { categoria: datos.categoria.trim() || null } : {}),
        ...(datos.privacidad !== undefined ? { privacidad: datos.privacidad as any } : {}),
        actualizado_en: new Date(),
      },
      include: {
        _count: { select: { miembros_comunidad: true, canales_comunidad: true } },
      },
    });

    return {
      id: actualizada.id.toString(),
      nombre: actualizada.nombre,
      descripcion: actualizada.descripcion,
      imagen: actualizada.imagen,
      categoria: actualizada.categoria,
      privacidad: actualizada.privacidad,
      creadorId: actualizada.creador_id.toString(),
      totalMiembros: actualizada._count.miembros_comunidad,
      totalCanales: actualizada._count.canales_comunidad,
      creadoEn: actualizada.creado_en,
    };
  }

  async agregarMiembro(
    usuarioIdString: string,
    comunidadIdString: string,
    datos: AgregarMiembroDto,
  ) {
    const actorId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const nuevoUsuarioId = this.convertirId(datos.usuarioId);
    await this.comprobarAdministracion(actorId, comunidadId);

    if (actorId === nuevoUsuarioId) {
      throw new BadRequestException('Ya perteneces a esta comunidad');
    }

    const nuevoUsuario = await this.prisma.usuarios.findFirst({
      where: { id: nuevoUsuarioId, estado: 'activo' },
      select: { id: true },
    });
    if (!nuevoUsuario) {
      throw new NotFoundException('El usuario no existe o no está activo');
    }

    const existente = await this.prisma.miembros_comunidad.findUnique({
      where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: nuevoUsuarioId } },
    });
    if (existente) {
      throw new ConflictException('El usuario ya pertenece a esta comunidad');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.miembros_comunidad.create({
        data: { comunidad_id: comunidadId, usuario_id: nuevoUsuarioId, rol: 'miembro' },
      });
      const solicitud = await tx.solicitudes_comunidad.findUnique({
        where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: nuevoUsuarioId } },
      });
      if (solicitud?.estado === 'pendiente') {
        await tx.solicitudes_comunidad.update({
          where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: nuevoUsuarioId } },
          data: { estado: 'aceptada', respondido_en: new Date() },
        });
      }
      const comunidad = await tx.comunidades.findUnique({ where: { id: comunidadId }, select: { nombre: true } });
      await this.registrarNotificacion(
        tx, nuevoUsuarioId, 'nuevo_miembro', 'Te añadieron a una comunidad',
        `Ahora formas parte de «${comunidad?.nombre ?? 'una comunidad'}».`, comunidadId,
      );
    });

    return { mensaje: 'Participante añadido correctamente' };
  }

  async actualizarRolMiembro(
    usuarioIdString: string,
    comunidadIdString: string,
    miembroIdString: string,
    datos: ActualizarRolMiembroDto,
  ) {
    const actorId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const miembroId = this.convertirId(miembroIdString);
    const actor = await this.comprobarAdministracion(actorId, comunidadId);

    if (actor.rol !== 'propietario') {
      throw new ForbiddenException('Solo el propietario puede cambiar roles de administración');
    }
    if (actorId === miembroId) {
      throw new BadRequestException('No puedes cambiar tu propio rol');
    }

    const miembro = await this.prisma.miembros_comunidad.findUnique({
      where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: miembroId } },
    });
    if (!miembro) throw new NotFoundException('Participante no encontrado');
    if (miembro.rol === 'propietario') {
      throw new ForbiddenException('No se puede modificar el rol del propietario');
    }

    await this.prisma.miembros_comunidad.update({
      where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: miembroId } },
      data: { rol: datos.rol as any },
    });
    return { mensaje: 'Rol actualizado correctamente', usuarioId: miembroId.toString(), rol: datos.rol };
  }

  async salir(usuarioIdString: string, comunidadIdString: string) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const miembro = await this.prisma.miembros_comunidad.findUnique({
      where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: usuarioId } },
    });
    if (!miembro) throw new NotFoundException('No perteneces a esta comunidad');
    if (miembro.rol === 'propietario') {
      throw new ForbiddenException('El propietario debe transferir la propiedad antes de salir');
    }
    await this.prisma.miembros_comunidad.delete({
      where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: usuarioId } },
    });
    return { mensaje: 'Has salido de la comunidad' };
  }

  async obtenerPorId(
    comunidadIdString: string,
    usuarioIdString?: string,
  ) {
    const comunidadId = this.convertirId(comunidadIdString);

    const comunidad = await this.prisma.comunidades.findUnique({
      where: {
        id: comunidadId,
      },
      include: {
        _count: {
          select: {
            miembros_comunidad: true,
            canales_comunidad: true,
          },
        },
      },
    });

    if (!comunidad) {
      throw new NotFoundException('Comunidad no encontrada');
    }

    if (comunidad.privacidad === 'privada') {
      if (!usuarioIdString) {
        throw new ForbiddenException(
          'Debes iniciar sesión para acceder a esta comunidad',
        );
      }

      const usuarioId = this.convertirId(usuarioIdString);

      const miembro = await this.prisma.miembros_comunidad.findUnique({
        where: {
          comunidad_id_usuario_id: {
            comunidad_id: comunidadId,
            usuario_id: usuarioId,
          },
        },
      });

      if (!miembro) {
        throw new ForbiddenException(
          'No perteneces a esta comunidad privada',
        );
      }
    }

    return {
      id: comunidad.id.toString(),
      nombre: comunidad.nombre,
      descripcion: comunidad.descripcion,
      imagen: comunidad.imagen,
      categoria: comunidad.categoria,
      privacidad: comunidad.privacidad,
      creadorId: comunidad.creador_id.toString(),
      totalMiembros: comunidad._count.miembros_comunidad,
      totalCanales: comunidad._count.canales_comunidad,
      creadoEn: comunidad.creado_en,
    };
  }

  async unirsePublica(
    usuarioIdString: string,
    comunidadIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);

    const comunidad = await this.prisma.comunidades.findUnique({
      where: { id: comunidadId },
    });

    if (!comunidad) {
      throw new NotFoundException('Comunidad no encontrada');
    }

    if (comunidad.privacidad !== 'publica') {
      throw new ForbiddenException(
        'Esta comunidad requiere una solicitud de ingreso',
      );
    }

    const existente = await this.prisma.miembros_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: usuarioId,
        },
      },
    });

    if (existente) {
      throw new ConflictException(
        'Ya perteneces a esta comunidad',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.miembros_comunidad.create({
        data: { comunidad_id: comunidadId, usuario_id: usuarioId, rol: 'miembro' },
      });
      await this.notificarAdministradores(
        tx, comunidadId, 'nuevo_miembro', 'Nuevo participante',
        `Una persona se unió a «${comunidad.nombre}».`,
      );
    });

    return {
      mensaje: 'Te has unido a la comunidad correctamente',
    };
  }

  async solicitarIngreso(
    usuarioIdString: string,
    comunidadIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);

    const comunidad = await this.prisma.comunidades.findUnique({
      where: { id: comunidadId },
    });

    if (!comunidad) {
      throw new NotFoundException('Comunidad no encontrada');
    }

    if (comunidad.privacidad !== 'privada') {
      throw new BadRequestException(
        'Esta comunidad es pública; puedes unirte directamente',
      );
    }

    const miembro = await this.prisma.miembros_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: usuarioId,
        },
      },
    });

    if (miembro) {
      throw new ConflictException(
        'Ya perteneces a esta comunidad',
      );
    }

    const solicitud = await this.prisma.solicitudes_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: usuarioId,
        },
      },
    });

    if (solicitud?.estado === 'pendiente') {
      throw new ConflictException(
        'Ya tienes una solicitud pendiente',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      if (solicitud) {
        await tx.solicitudes_comunidad.update({
          where: { comunidad_id_usuario_id: { comunidad_id: comunidadId, usuario_id: usuarioId } },
          data: { estado: 'pendiente', creado_en: new Date(), respondido_en: null },
        });
      } else {
        await tx.solicitudes_comunidad.create({
          data: { comunidad_id: comunidadId, usuario_id: usuarioId, estado: 'pendiente' },
        });
      }
      await this.notificarAdministradores(
        tx, comunidadId, 'solicitud_comunidad', 'Nueva solicitud de ingreso',
        `Hay una nueva solicitud para unirse a «${comunidad.nombre}».`,
      );
    });

    return {
      mensaje: 'Solicitud de ingreso enviada correctamente',
    };
  }

  async listarSolicitudes(
    usuarioIdString: string,
    comunidadIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);

    await this.comprobarAdministracion(
      usuarioId,
      comunidadId,
    );

    const solicitudes =
      await this.prisma.solicitudes_comunidad.findMany({
        where: {
          comunidad_id: comunidadId,
          estado: 'pendiente',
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
        orderBy: {
          creado_en: 'asc',
        },
      });

    return solicitudes.map((solicitud) => ({
      usuario: {
        id: solicitud.usuarios.id.toString(),
        nombre: solicitud.usuarios.nombre_completo,
        nombreUsuario: solicitud.usuarios.nombre_usuario,
        fotoPerfil: solicitud.usuarios.foto_perfil,
      },
      creadoEn: solicitud.creado_en,
    }));
  }

  async responderSolicitud(
    usuarioIdString: string,
    comunidadIdString: string,
    solicitanteIdString: string,
    aceptar: boolean,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const solicitanteId = this.convertirId(solicitanteIdString);

    await this.comprobarAdministracion(
      usuarioId,
      comunidadId,
    );

    const solicitud =
      await this.prisma.solicitudes_comunidad.findUnique({
        where: {
          comunidad_id_usuario_id: {
            comunidad_id: comunidadId,
            usuario_id: solicitanteId,
          },
        },
      });

    if (!solicitud || solicitud.estado !== 'pendiente') {
      throw new NotFoundException(
        'Solicitud pendiente no encontrada',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.solicitudes_comunidad.update({
        where: {
          comunidad_id_usuario_id: {
            comunidad_id: comunidadId,
            usuario_id: solicitanteId,
          },
        },
        data: {
          estado: aceptar ? 'aceptada' : 'rechazada',
          respondido_en: new Date(),
        },
      });

      if (aceptar) {
        await tx.miembros_comunidad.create({
          data: {
            comunidad_id: comunidadId,
            usuario_id: solicitanteId,
            rol: 'miembro',
          },
        });
      }
      const comunidad = await tx.comunidades.findUnique({ where: { id: comunidadId }, select: { nombre: true } });
      await this.registrarNotificacion(
        tx, solicitanteId, aceptar ? 'nuevo_miembro' : 'sistema',
        aceptar ? 'Solicitud aceptada' : 'Solicitud rechazada',
        aceptar
          ? `Tu solicitud fue aceptada. Ya formas parte de «${comunidad?.nombre ?? 'la comunidad'}».`
          : `Tu solicitud para ingresar a «${comunidad?.nombre ?? 'la comunidad'}» fue rechazada.`,
        comunidadId,
      );
    });

    return {
      mensaje: aceptar
        ? 'Solicitud aceptada correctamente'
        : 'Solicitud rechazada correctamente',
    };
  }

  async listarMiembros(
    usuarioIdString: string,
    comunidadIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);

    const comunidad = await this.prisma.comunidades.findUnique({
      where: { id: comunidadId },
    });

    if (!comunidad) {
      throw new NotFoundException('Comunidad no encontrada');
    }

    if (comunidad.privacidad === 'privada') {
      const miembro = await this.prisma.miembros_comunidad.findUnique({
        where: {
          comunidad_id_usuario_id: {
            comunidad_id: comunidadId,
            usuario_id: usuarioId,
          },
        },
      });

      if (!miembro) {
        throw new ForbiddenException(
          'No tienes acceso a los miembros de esta comunidad',
        );
      }
    }

    const miembros = await this.prisma.miembros_comunidad.findMany({
      where: {
        comunidad_id: comunidadId,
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
      orderBy: {
        unido_en: 'asc',
      },
    });

    return miembros.map((miembro) => ({
      usuario: {
        id: miembro.usuarios.id.toString(),
        nombre: miembro.usuarios.nombre_completo,
        nombreUsuario: miembro.usuarios.nombre_usuario,
        fotoPerfil: miembro.usuarios.foto_perfil,
      },
      rol: miembro.rol,
      unidoEn: miembro.unido_en,
    }));
  }

  async expulsarMiembro(
    usuarioIdString: string,
    comunidadIdString: string,
    miembroIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const miembroId = this.convertirId(miembroIdString);

    await this.comprobarAdministracion(
      usuarioId,
      comunidadId,
    );

    if (usuarioId === miembroId) {
      throw new BadRequestException(
        'No puedes expulsarte a ti mismo',
      );
    }

    const miembro = await this.prisma.miembros_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: miembroId,
        },
      },
    });

    if (!miembro) {
      throw new NotFoundException('Miembro no encontrado');
    }

    if (miembro.rol === 'propietario') {
      throw new ForbiddenException(
        'No puedes expulsar al propietario',
      );
    }

    const actor = await this.prisma.miembros_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: usuarioId,
        },
      },
    });

    if (
      actor?.rol === 'administrador' &&
      miembro.rol === 'administrador'
    ) {
      throw new ForbiddenException(
        'Un administrador no puede expulsar a otro administrador',
      );
    }

    await this.prisma.miembros_comunidad.delete({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: miembroId,
        },
      },
    });

    return {
      mensaje: 'Miembro expulsado correctamente',
    };
  }


  /** Elimina una comunidad completa. La operación es exclusiva del propietario. */
  async eliminar(usuarioIdString: string, comunidadIdString: string) {
    const usuarioId = this.convertirId(usuarioIdString);
    const comunidadId = this.convertirId(comunidadIdString);
    const actor = await this.comprobarAdministracion(usuarioId, comunidadId);

    if (actor.rol !== 'propietario') {
      throw new ForbiddenException('Solo el propietario puede eliminar la comunidad');
    }

    const comunidad = await this.prisma.comunidades.findUnique({
      where: { id: comunidadId },
      include: {
        canales_comunidad: {
          select: {
            mensajes: {
              select: {
                id: true,
                archivos_adjuntos: { select: { ruta_archivo: true } },
              },
            },
          },
        },
      },
    });

    if (!comunidad || comunidad.creador_id !== usuarioId) {
      throw new NotFoundException('Comunidad no encontrada o no eres su propietario');
    }

    const mensajes = comunidad.canales_comunidad.flatMap((canal) => canal.mensajes);
    const idsMensajes = mensajes.map((mensaje) => mensaje.id);
    const rutasArchivos = mensajes.flatMap((mensaje) =>
      mensaje.archivos_adjuntos.map((archivo) => archivo.ruta_archivo),
    );

    await this.prisma.$transaction(async (tx) => {
      if (idsMensajes.length) {
        await tx.reportes.updateMany({
          where: { mensaje_reportado_id: { in: idsMensajes } },
          data: { mensaje_reportado_id: null },
        });
      }
      await tx.comunidades.delete({ where: { id: comunidadId } });
    });

    eliminarArchivosSubidos(rutasArchivos);
    return { mensaje: 'Comunidad eliminada correctamente', id: comunidadId.toString() };
  }

  private async comprobarAdministracion(
    usuarioId: bigint,
    comunidadId: bigint,
  ) {
    const miembro = await this.prisma.miembros_comunidad.findUnique({
      where: {
        comunidad_id_usuario_id: {
          comunidad_id: comunidadId,
          usuario_id: usuarioId,
        },
      },
    });

    if (
      !miembro ||
      !['propietario', 'administrador'].includes(miembro.rol)
    ) {
      throw new ForbiddenException(
        'No tienes permisos para administrar esta comunidad',
      );
    }

    return miembro;
  }
}
