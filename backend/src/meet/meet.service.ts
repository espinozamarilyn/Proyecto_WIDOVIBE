import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ConfiguracionSistemaService } from '../admin/configuracion-sistema.service';

@Injectable()
export class MeetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configuracionSistema: ConfiguracionSistemaService,
  ) {}

  // Los modelos nuevos se materializan en el cliente al ejecutar prisma generate.
  // Este acceso aislado mantiene el build del módulo legible también antes de regenerarlo.
  private get reunionesModel(): any {
    return (this.prisma as any).reuniones;
  }
  private get participantesModel(): any {
    return (this.prisma as any).reuniones_participantes;
  }

  private validarId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException(
        'El identificador del usuario no es válido',
      );
    }
    return BigInt(id);
  }

  async listarContactos(usuarioId: string) {
    const id = this.validarId(usuarioId);
    const relaciones = await this.prisma.solicitudes_contacto.findMany({
      where: {
        estado: 'aceptada',
        OR: [{ remitente_id: id }, { destinatario_id: id }],
      },
      select: {
        remitente_id: true,
        destinatario_id: true,
      },
    });

    const idsBase = [
      ...new Set(
        relaciones.map((item) =>
          (item.remitente_id === id
            ? item.destinatario_id
            : item.remitente_id
          ).toString(),
        ),
      ),
    ];

    if (!idsBase.length) return [];
    const idsBigInt = idsBase.map((value) => BigInt(value));
    const bloqueos = await this.prisma.bloqueos.findMany({
      where: {
        OR: [
          { usuario_id: id, bloqueado_id: { in: idsBigInt } },
          { bloqueado_id: id, usuario_id: { in: idsBigInt } },
        ],
      },
      select: { usuario_id: true, bloqueado_id: true },
    });
    const idsBloqueados = new Set(
      bloqueos.map((item) =>
        (item.usuario_id === id
          ? item.bloqueado_id
          : item.usuario_id
        ).toString(),
      ),
    );
    const ids = idsBase.filter((value) => !idsBloqueados.has(value));
    if (!ids.length) return [];

    const usuarios = await this.prisma.usuarios.findMany({
      where: {
        id: { in: ids.map((value) => BigInt(value)) },
        estado: 'activo',
      },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        foto_perfil: true,
        ultimo_acceso: true,
        configuracion_usuario: { select: { mostrar_estado_conexion: true } },
      },
      orderBy: { nombre_completo: 'asc' },
    });

    return usuarios.map((usuario) => ({
      id: usuario.id.toString(),
      nombre_completo: usuario.nombre_completo,
      nombre_usuario: usuario.nombre_usuario,
      foto_perfil: usuario.foto_perfil,
      // No divulgar la última conexión cuando el contacto desactivó su presencia.
      ultimo_acceso: usuario.configuracion_usuario?.mostrar_estado_conexion === false
        ? null
        : usuario.ultimo_acceso,
    }));
  }

  private async validarContactos(usuarioId: bigint, invitadosIds: string[]) {
    const ids = [...new Set(invitadosIds)].map((id) => this.validarId(id));
    if (ids.some((id) => id === usuarioId)) {
      throw new BadRequestException('No puedes invitarte a tu propia reunión');
    }
    if (!ids.length) return [] as bigint[];

    const relaciones = await this.prisma.solicitudes_contacto.findMany({
      where: {
        estado: 'aceptada',
        OR: [
          { remitente_id: usuarioId, destinatario_id: { in: ids } },
          { destinatario_id: usuarioId, remitente_id: { in: ids } },
        ],
      },
      select: { remitente_id: true, destinatario_id: true },
    });
    const autorizados = new Set(
      relaciones.map((relacion) =>
        (relacion.remitente_id === usuarioId
          ? relacion.destinatario_id
          : relacion.remitente_id
        ).toString(),
      ),
    );
    const noAutorizados = ids.filter((id) => !autorizados.has(id.toString()));
    if (noAutorizados.length) {
      throw new ForbiddenException('Solo puedes invitar a contactos aceptados');
    }

    const bloqueos = await this.prisma.bloqueos.findMany({
      where: {
        OR: [
          { usuario_id: usuarioId, bloqueado_id: { in: ids } },
          { bloqueado_id: usuarioId, usuario_id: { in: ids } },
        ],
      },
      select: { usuario_id: true, bloqueado_id: true },
    });
    if (bloqueos.length) {
      throw new ForbiddenException(
        'No puedes invitar a un contacto con quien existe un bloqueo',
      );
    }

    const activos = await this.prisma.usuarios.findMany({
      where: { id: { in: ids }, estado: 'activo' },
      select: { id: true },
    });
    if (activos.length !== ids.length) {
      throw new NotFoundException(
        'Uno o más contactos ya no están disponibles',
      );
    }
    return ids;
  }

  private async verificarSinBloqueo(
    usuarioA: bigint,
    usuarioB: bigint,
  ): Promise<void> {
    if (usuarioA === usuarioB) return;
    const bloqueo = await this.prisma.bloqueos.findFirst({
      where: {
        OR: [
          { usuario_id: usuarioA, bloqueado_id: usuarioB },
          { usuario_id: usuarioB, bloqueado_id: usuarioA },
        ],
      },
      select: { usuario_id: true },
    });
    if (bloqueo)
      throw new ForbiddenException('No tienes acceso a esta reunión');
  }

  async crear(
    usuarioId: string,
    datos: { nombre: string; invitadosIds?: string[] },
  ) {
    const creadorId = this.validarId(usuarioId);
    const nombre = datos.nombre.trim();
    const limites = await this.configuracionSistema.obtener();
    const reunionesActivas = await this.prisma.reuniones.count({
      where: {
        estado: 'activa',
        OR: [
          { creador_id: creadorId },
          { participantes: { some: { usuario_id: creadorId, estado: 'participando' } } },
        ],
      },
    });
    if (reunionesActivas >= limites.reunionesActivasPorUsuario) {
      throw new HttpException(
  `Has alcanzado el límite de ${limites.reunionesActivasPorUsuario} reuniones activas por usuario.`,
  HttpStatus.TOO_MANY_REQUESTS,
);
    }
    if (nombre.length < 2 || nombre.length > 100) {
      throw new BadRequestException(
        'El nombre de la reunión debe tener entre 2 y 100 caracteres',
      );
    }
    const invitados = await this.validarContactos(
      creadorId,
      datos.invitadosIds ?? [],
    );
    const codigo = randomBytes(24).toString('base64url');

    await this.prisma.$transaction(async (tx) => {
      const reunion = await (tx as any).reuniones.create({
        data: {
          codigo,
          nombre,
          creador_id: creadorId,
          estado: 'activa',
          acceso_por_enlace: true,
        },
      });
      await (tx as any).reuniones_participantes.createMany({
        data: [
          {
            reunion_id: reunion.id,
            usuario_id: creadorId,
            invitado_por: creadorId,
            rol: 'anfitrion',
            estado: 'participando',
            unido_en: new Date(),
          },
          ...invitados.map((id) => ({
            reunion_id: reunion.id,
            usuario_id: id,
            invitado_por: creadorId,
            rol: 'invitado' as const,
            estado: 'invitado' as const,
          })),
        ],
      });
    });
    return this.obtener(codigo, usuarioId);
  }

  async listarMias(usuarioId: string) {
    const id = this.validarId(usuarioId);
    const reuniones = await this.reunionesModel.findMany({
      where: {
        OR: [
          { creador_id: id },
          { participantes: { some: { usuario_id: id } } },
        ],
      },
      include: {
        participantes: {
          include: {
            usuario: {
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
      orderBy: { creado_en: 'desc' },
      take: 20,
    });
    return reuniones.map((reunion: any) => this.serializar(reunion, usuarioId));
  }

  async obtener(codigo: string, usuarioId: string) {
    const userId = this.validarId(usuarioId);
    const reunion = await this.reunionesModel.findUnique({
      where: { codigo },
      include: {
        participantes: {
          include: {
            usuario: {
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
    if (!reunion)
      throw new NotFoundException(
        'La reunión no existe o el enlace no es válido',
      );
    await this.verificarSinBloqueo(reunion.creador_id, userId);
    if (reunion.estado !== 'activa')
      throw new ForbiddenException('Esta reunión ya finalizó');

    const esParticipante = (
      reunion.participantes as Array<{ usuario_id: bigint }>
    ).some((item) => item.usuario_id === userId);
    if (!esParticipante && !reunion.acceso_por_enlace) {
      throw new ForbiddenException('No tienes invitación para esta reunión');
    }
    return this.serializar(reunion, usuarioId);
  }

  async unirse(codigo: string, usuarioId: string) {
    const userId = this.validarId(usuarioId);
    const reunion = await this.reunionesModel.findUnique({ where: { codigo } });
    if (!reunion) throw new NotFoundException('La reunión no existe');
    await this.verificarSinBloqueo(reunion.creador_id, userId);
    if (reunion.estado !== 'activa')
      throw new ForbiddenException('La reunión ya finalizó');
    if (!reunion.acceso_por_enlace) {
      const invitacion = await this.participantesModel.findUnique({
        where: {
          reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: userId },
        },
      });
      if (!invitacion)
        throw new ForbiddenException('No tienes invitación para esta reunión');
    }

    const usuario = await this.prisma.usuarios.findUnique({
      where: { id: userId },
      select: { estado: true },
    });
    if (!usuario || usuario.estado !== 'activo')
      throw new ForbiddenException('Tu cuenta no puede unirse a la reunión');

    await this.participantesModel.upsert({
      where: {
        reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: userId },
      },
      create: {
        reunion_id: reunion.id,
        usuario_id: userId,
        invitado_por: reunion.creador_id,
        rol: 'invitado',
        estado: 'participando',
        unido_en: new Date(),
        salio_en: null,
      },
      update: { estado: 'participando', unido_en: new Date(), salio_en: null },
    });
    return this.obtener(codigo, usuarioId);
  }

  async salir(codigo: string, usuarioId: string) {
    const userId = this.validarId(usuarioId);
    const reunion = await this.obtenerReunionBase(codigo);
    const participacion = await this.participantesModel.findUnique({
      where: {
        reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: userId },
      },
    });
    if (!participacion)
      throw new ForbiddenException('No formas parte de esta reunión');
    await this.participantesModel.update({
      where: {
        reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: userId },
      },
      data: { estado: 'salio', salio_en: new Date() },
    });
    return { mensaje: 'Has salido de la reunión' };
  }

  async finalizar(codigo: string, usuarioId: string) {
    const userId = this.validarId(usuarioId);
    const reunion = await this.obtenerReunionBase(codigo);
    if (reunion.creador_id !== userId)
      throw new ForbiddenException(
        'Solo el anfitrión puede finalizar la reunión para todos',
      );
    await this.prisma.$transaction([
      this.reunionesModel.update({
        where: { id: reunion.id },
        data: { estado: 'finalizada', finalizado_en: new Date() },
      }),
      this.participantesModel.updateMany({
        where: { reunion_id: reunion.id, estado: 'participando' },
        data: { estado: 'salio', salio_en: new Date() },
      }),
    ]);
    return { mensaje: 'La reunión finalizó para todos' };
  }

  async invitar(codigo: string, usuarioId: string, invitadosIds: string[]) {
    const userId = this.validarId(usuarioId);
    const reunion = await this.obtenerReunionBase(codigo);
    const participacionSolicitante = await this.participantesModel.findUnique({
      where: {
        reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: userId },
      },
      select: { estado: true },
    });
    if (
      reunion.creador_id !== userId &&
      participacionSolicitante?.estado !== 'participando'
    ) {
      throw new ForbiddenException(
        'Debes estar dentro de la reunión para invitar contactos',
      );
    }
    const invitados = await this.validarContactos(userId, invitadosIds);
    await Promise.all(
      invitados.map((id) => this.verificarSinBloqueo(reunion.creador_id, id)),
    );
    const existentes = await this.participantesModel.findMany({
      where: { reunion_id: reunion.id, usuario_id: { in: invitados } },
      select: { usuario_id: true, estado: true },
    });
    const porId = new Map<string, string>(
      (existentes as Array<{ usuario_id: bigint; estado: string }>).map(
        (item) => [item.usuario_id.toString(), item.estado],
      ),
    );
    const operaciones = invitados
      .filter(
        (id) =>
          !['participando', 'invitado'].includes(
            porId.get(id.toString()) ?? '',
          ),
      )
      .map((id) =>
        this.participantesModel.upsert({
          where: {
            reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: id },
          },
          create: {
            reunion_id: reunion.id,
            usuario_id: id,
            invitado_por: userId,
            rol: 'invitado',
            estado: 'invitado',
          },
          update: { invitado_por: userId, estado: 'invitado', salio_en: null },
        }),
      );
    if (operaciones.length) await this.prisma.$transaction(operaciones);
    return this.obtener(codigo, usuarioId);
  }

  async validarParticipante(
    codigo: string,
    usuarioId: string,
  ): Promise<boolean> {
    if (!/^[1-9]\d*$/.test(usuarioId)) return false;
    const id = BigInt(usuarioId);
    const reunion = await this.reunionesModel.findUnique({ where: { codigo } });
    if (!reunion || reunion.estado !== 'activa') return false;

    const [usuario, participante, bloqueo] = await Promise.all([
      this.prisma.usuarios.findUnique({
        where: { id },
        select: { estado: true },
      }),
      this.participantesModel.findUnique({
        where: {
          reunion_id_usuario_id: { reunion_id: reunion.id, usuario_id: id },
        },
        select: { estado: true },
      }),
      this.prisma.bloqueos.findFirst({
        where: {
          OR: [
            { usuario_id: reunion.creador_id, bloqueado_id: id },
            { usuario_id: id, bloqueado_id: reunion.creador_id },
          ],
        },
        select: { usuario_id: true },
      }),
    ]);
    return (
      usuario?.estado === 'activo' &&
      participante?.estado === 'participando' &&
      !bloqueo
    );
  }

  private async obtenerReunionBase(codigo: string) {
    const reunion = await this.reunionesModel.findUnique({ where: { codigo } });
    if (!reunion) throw new NotFoundException('La reunión no existe');
    if (reunion.estado !== 'activa')
      throw new ForbiddenException('La reunión ya finalizó');
    return reunion;
  }

  private serializar(reunion: any, usuarioId: string) {
    const participantes = (reunion.participantes ?? []).map((item: any) => ({
      id: item.usuario.id.toString(),
      nombre_completo: item.usuario.nombre_completo,
      nombre_usuario: item.usuario.nombre_usuario,
      foto_perfil: item.usuario.foto_perfil,
      rol: item.rol,
      estado: item.estado,
    }));
    return {
      codigo: reunion.codigo,
      nombre: reunion.nombre,
      creador_id: reunion.creador_id.toString(),
      es_anfitrion: reunion.creador_id.toString() === usuarioId,
      estado: reunion.estado,
      creado_en: reunion.creado_en,
      participantes,
      enlace: `/app/meet/sala/?codigo=${encodeURIComponent(reunion.codigo)}`,
    };
  }
}
