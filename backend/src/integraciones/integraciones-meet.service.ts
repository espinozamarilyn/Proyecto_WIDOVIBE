import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { IntegracionClaims } from './integracion.guard';
import { CrearReunionIntegracionDto } from './dto/crear-reunion-integracion.dto';
import { EnviarSenalMeetDto } from './dto/enviar-senal-meet.dto';
import { InvitarParticipantesMeetDto } from './dto/invitar-participantes-meet.dto';

interface MeetingRow {
  id: bigint;
  codigo: string;
  nombre: string;
  estado: string;
  acceso_por_enlace: number | boolean;
  max_participantes: number;
  creador_usuario_id: bigint;
  creado_en: Date;
}

@Injectable()
export class IntegracionesMeetService {
  private readonly maxParticipantes = 6;

  constructor(private readonly prisma: PrismaService) {}

  private exigirPermiso(claims: IntegracionClaims, permiso: string): void {
    if (!claims.scopes?.includes(permiso)) throw new ForbiddenException(`La aplicación no tiene el permiso ${permiso}.`);
  }

  private ids(claims: IntegracionClaims) {
    if (!claims.projectId || !claims.integrationUserId) throw new ForbiddenException('La sesión no identifica al usuario integrado.');
    return { proyectoId: BigInt(claims.projectId), usuarioId: BigInt(claims.integrationUserId) };
  }

  private idValido(valor: string): bigint {
    if (!/^[1-9]\d*$/.test(valor)) throw new BadRequestException('El identificador no es válido.');
    return BigInt(valor);
  }

  private async obtenerReunion(proyectoId: bigint, codigo: string): Promise<MeetingRow> {
    const limpio = codigo.trim();
    if (!/^[a-f0-9-]{12,64}$/i.test(limpio)) throw new BadRequestException('El código de reunión no tiene un formato válido.');
    const rows = await this.prisma.$queryRaw<MeetingRow[]>`
      SELECT id, codigo, nombre, estado, acceso_por_enlace, max_participantes,
        creador_usuario_id, creado_en
      FROM integraciones_reuniones
      WHERE proyecto_id = ${proyectoId} AND codigo = ${limpio}
      LIMIT 1
    `;
    if (!rows[0]) throw new NotFoundException('La reunión no existe en esta aplicación.');
    return rows[0];
  }

  private async exigirParticipante(proyectoId: bigint, reunionId: bigint, usuarioId: bigint) {
    const rows = await this.prisma.$queryRaw<Array<{ rol: string; estado: string }>>`
      SELECT p.rol, p.estado FROM integraciones_reuniones_participantes p
      INNER JOIN integraciones_reuniones r ON r.id = p.reunion_id AND r.proyecto_id = ${proyectoId}
      WHERE p.reunion_id = ${reunionId} AND p.usuario_integracion_id = ${usuarioId}
      LIMIT 1
    `;
    if (!rows[0] || rows[0].estado !== 'participando') throw new ForbiddenException('Debes estar dentro de la reunión para realizar esta acción.');
    return rows[0];
  }

  private serializarReunion(row: MeetingRow, totalParticipantes = 0) {
    return {
      id: row.id.toString(), codigo: row.codigo, nombre: row.nombre, estado: row.estado,
      accesoPorEnlace: Boolean(row.acceso_por_enlace), maxParticipantes: row.max_participantes,
      creadorId: row.creador_usuario_id.toString(), creadoEn: row.creado_en,
      totalParticipantes,
    };
  }

  async listar(claims: IntegracionClaims) {
    this.exigirPermiso(claims, 'meet:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const rows = await this.prisma.$queryRaw<Array<MeetingRow & { total_participantes: bigint; mi_rol: string; mi_estado: string }>>`
      SELECT r.id, r.codigo, r.nombre, r.estado, r.acceso_por_enlace, r.max_participantes,
        r.creador_usuario_id, r.creado_en,
        (SELECT COUNT(*) FROM integraciones_reuniones_participantes p
          WHERE p.reunion_id = r.id AND p.estado = 'participando'
            AND (p.ultimo_latido IS NULL OR p.ultimo_latido >= DATE_SUB(NOW(), INTERVAL 45 SECOND))) AS total_participantes,
        mio.rol AS mi_rol, mio.estado AS mi_estado
      FROM integraciones_reuniones r
      INNER JOIN integraciones_reuniones_participantes mio
        ON mio.reunion_id = r.id AND mio.usuario_integracion_id = ${usuarioId}
      WHERE r.proyecto_id = ${proyectoId} AND r.estado = 'activa'
      ORDER BY r.creado_en DESC LIMIT 30
    `;
    return rows.map((row) => ({ ...this.serializarReunion(row, Number(row.total_participantes)), miRol: row.mi_rol, miEstado: row.mi_estado }));
  }

  async crear(claims: IntegracionClaims, datos: CrearReunionIntegracionDto) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const nombre = datos.nombre.trim();
    if (nombre.length < 2) throw new BadRequestException('El nombre de la reunión es demasiado corto.');
    const codigo = randomBytes(16).toString('hex');
    const row = await this.prisma.$transaction(async (tx) => {
      // Bloquea la identidad para evitar que dos peticiones simultáneas superen el límite personal.
      const identidad = await tx.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM integraciones_usuarios
        WHERE id = ${usuarioId} AND proyecto_id = ${proyectoId} FOR UPDATE
      `;
      if (!identidad[0]) throw new ForbiddenException('La identidad integrada no está disponible.');
      const activos = await tx.$queryRaw<Array<{ total: bigint }>>`
        SELECT COUNT(*) AS total FROM integraciones_reuniones r
        INNER JOIN integraciones_reuniones_participantes p ON p.reunion_id = r.id
        WHERE r.proyecto_id = ${proyectoId} AND r.estado = 'activa'
          AND p.usuario_integracion_id = ${usuarioId} AND p.estado = 'participando'
          AND (p.ultimo_latido IS NULL OR p.ultimo_latido >= DATE_SUB(NOW(), INTERVAL 45 SECOND))
      `;
      if (Number(activos[0]?.total ?? 0) >= 3) throw new ForbiddenException('Ya participas en el máximo de 3 reuniones simultáneas.');
      await tx.$executeRaw`
        INSERT INTO integraciones_reuniones
          (proyecto_id, codigo, nombre, creador_usuario_id, estado, acceso_por_enlace,
           max_participantes, creado_en)
        VALUES (${proyectoId}, ${codigo}, ${nombre}, ${usuarioId}, 'activa', ${datos.accesoPorEnlace ?? true}, ${this.maxParticipantes}, NOW())
      `;
      const inserted = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
      await tx.$executeRaw`
        INSERT INTO integraciones_reuniones_participantes
          (reunion_id, usuario_integracion_id, rol, estado, invitado_en, unido_en, ultimo_latido)
        VALUES (${inserted[0].id}, ${usuarioId}, 'anfitrion', 'participando', NOW(), NOW(), NOW())
      `;
      const rows = await tx.$queryRaw<MeetingRow[]>`
        SELECT id, codigo, nombre, estado, acceso_por_enlace, max_participantes,
          creador_usuario_id, creado_en
        FROM integraciones_reuniones WHERE id = ${inserted[0].id} LIMIT 1
      `;
      return rows[0];
    });
    return { ...this.serializarReunion(row, 1), miRol: 'anfitrion', miEstado: 'participando' };
  }

  async invitar(claims: IntegracionClaims, codigo: string, datos: InvitarParticipantesMeetDto) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    if (reunion.estado !== 'activa') throw new BadRequestException('La reunión ya finalizó.');
    if (reunion.creador_usuario_id !== usuarioId) throw new ForbiddenException('Solo el anfitrión puede invitar participantes.');
    await this.exigirParticipante(proyectoId, reunion.id, usuarioId);
    const idsExternos = [...new Set(datos.usuarioExternoIds.map((id) => id.trim()).filter(Boolean))];
    if (!idsExternos.length) throw new BadRequestException('Indica al menos un usuario para invitar.');
    const invitados: string[] = [];
    const noEncontrados: string[] = [];
    for (const externoId of idsExternos) {
      const usuarios = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM integraciones_usuarios
        WHERE proyecto_id = ${proyectoId} AND usuario_externo_id = ${externoId}
        LIMIT 1
      `;
      const invitadoId = usuarios[0]?.id;
      if (!invitadoId) { noEncontrados.push(externoId); continue; }
      if (invitadoId === usuarioId) continue;
      await this.prisma.$executeRaw`
        INSERT IGNORE INTO integraciones_reuniones_participantes
          (reunion_id, usuario_integracion_id, rol, estado, invitado_en)
        VALUES (${reunion.id}, ${invitadoId}, 'invitado', 'invitado', NOW())
      `;
      invitados.push(externoId);
    }
    return { codigo: reunion.codigo, invitados, noEncontrados };
  }

  async unirse(claims: IntegracionClaims, codigo: string) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunionInicial = await this.obtenerReunion(proyectoId, codigo);
    await this.prisma.$transaction(async (tx) => {
      // Serializa las uniones del mismo usuario y después bloquea la sala para respetar el aforo.
      const identidad = await tx.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM integraciones_usuarios
        WHERE id = ${usuarioId} AND proyecto_id = ${proyectoId} FOR UPDATE
      `;
      if (!identidad[0]) throw new ForbiddenException('La identidad integrada no está disponible.');
      const salas = await tx.$queryRaw<MeetingRow[]>`
        SELECT id, codigo, nombre, estado, acceso_por_enlace, max_participantes,
          creador_usuario_id, creado_en
        FROM integraciones_reuniones
        WHERE id = ${reunionInicial.id} AND proyecto_id = ${proyectoId}
        FOR UPDATE
      `;
      const reunion = salas[0];
      if (!reunion || reunion.estado !== 'activa') throw new BadRequestException('La reunión ya finalizó.');
      const existente = await tx.$queryRaw<Array<{ estado: string }>>`
        SELECT estado FROM integraciones_reuniones_participantes
        WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} LIMIT 1
      `;
      if (!existente.length && !reunion.acceso_por_enlace) {
        throw new ForbiddenException('Esta reunión es privada. Necesitas una invitación del anfitrión.');
      }
      const yaParticipa = existente[0]?.estado === 'participando';
      if (!yaParticipa) {
        const userActive = await tx.$queryRaw<Array<{ total: bigint }>>`
          SELECT COUNT(*) AS total FROM integraciones_reuniones_participantes p
          INNER JOIN integraciones_reuniones r ON r.id = p.reunion_id AND r.proyecto_id = ${proyectoId}
          WHERE p.usuario_integracion_id = ${usuarioId} AND p.estado = 'participando'
            AND r.estado = 'activa'
            AND (p.ultimo_latido IS NULL OR p.ultimo_latido >= DATE_SUB(NOW(), INTERVAL 45 SECOND))
        `;
        if (Number(userActive[0]?.total ?? 0) >= 3) {
          throw new ForbiddenException('Ya participas en el máximo de 3 reuniones simultáneas.');
        }
        const count = await tx.$queryRaw<Array<{ total: bigint }>>`
          SELECT COUNT(*) AS total FROM integraciones_reuniones_participantes
          WHERE reunion_id = ${reunion.id} AND estado = 'participando'
            AND (ultimo_latido IS NULL OR ultimo_latido >= DATE_SUB(NOW(), INTERVAL 45 SECOND))
        `;
        if (Number(count[0]?.total ?? 0) >= reunion.max_participantes) {
          throw new ForbiddenException(`La reunión alcanzó el máximo de ${reunion.max_participantes} participantes.`);
        }
      }
      await tx.$executeRaw`
        INSERT INTO integraciones_reuniones_participantes
          (reunion_id, usuario_integracion_id, rol, estado, invitado_en, unido_en, salio_en, ultimo_latido)
        VALUES (${reunion.id}, ${usuarioId}, 'invitado', 'participando', NOW(), NOW(), NULL, NOW())
        ON DUPLICATE KEY UPDATE estado = 'participando', unido_en = NOW(), salio_en = NULL, ultimo_latido = NOW()
      `;
    });
    return this.obtenerDetalle(claims, codigo);
  }

  async obtenerDetalle(claims: IntegracionClaims, codigo: string) {
    this.exigirPermiso(claims, 'meet:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    const membership = await this.prisma.$queryRaw<Array<{ rol: string; estado: string }>>`
      SELECT rol, estado FROM integraciones_reuniones_participantes
      WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} LIMIT 1
    `;
    if (!membership.length) throw new ForbiddenException('No formas parte de esta reunión.');
    await this.prisma.$executeRaw`
      UPDATE integraciones_reuniones_participantes
      SET estado = 'salio', salio_en = NOW()
      WHERE reunion_id = ${reunion.id} AND estado = 'participando'
        AND ultimo_latido IS NOT NULL AND ultimo_latido < DATE_SUB(NOW(), INTERVAL 45 SECOND)
    `;
    const membershipActualizada = await this.prisma.$queryRaw<Array<{ rol: string; estado: string }>>`
      SELECT rol, estado FROM integraciones_reuniones_participantes
      WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} LIMIT 1
    `;
    const participantes = await this.prisma.$queryRaw<Array<{ usuario_integracion_id: bigint; nombre: string; foto_url: string | null; rol: string; estado: string }>>`
      SELECT p.usuario_integracion_id, u.nombre, u.foto_url, p.rol, p.estado
      FROM integraciones_reuniones_participantes p
      INNER JOIN integraciones_usuarios u ON u.id = p.usuario_integracion_id AND u.proyecto_id = ${proyectoId}
      WHERE p.reunion_id = ${reunion.id} AND p.estado = 'participando'
        AND (p.ultimo_latido IS NULL OR p.ultimo_latido >= DATE_SUB(NOW(), INTERVAL 45 SECOND))
      ORDER BY p.rol ASC, p.unido_en ASC
    `;
    return {
      reunion: this.serializarReunion(reunion, participantes.length),
      miRol: membershipActualizada[0]?.rol ?? membership[0].rol,
      miEstado: membershipActualizada[0]?.estado ?? membership[0].estado, miUsuarioId: usuarioId.toString(),
      participantes: participantes.map((item) => ({ id: item.usuario_integracion_id.toString(), nombre: item.nombre, fotoUrl: item.foto_url, rol: item.rol, estado: item.estado })),
    };
  }

  async salir(claims: IntegracionClaims, codigo: string) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    await this.prisma.$executeRaw`
      UPDATE integraciones_reuniones_participantes
      SET estado = 'salio', salio_en = NOW()
      WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} AND estado = 'participando'
    `;
    return { codigo: reunion.codigo, estado: 'salio' };
  }

  async finalizar(claims: IntegracionClaims, codigo: string) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    if (reunion.creador_usuario_id !== usuarioId) throw new ForbiddenException('Solo el anfitrión puede finalizar la reunión.');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE integraciones_reuniones SET estado = 'finalizada', finalizado_en = NOW()
        WHERE id = ${reunion.id} AND proyecto_id = ${proyectoId} AND estado = 'activa'
      `;
      await tx.$executeRaw`
        UPDATE integraciones_reuniones_participantes
        SET estado = 'salio', salio_en = NOW()
        WHERE reunion_id = ${reunion.id} AND estado = 'participando'
      `;
    });
    return { codigo: reunion.codigo, estado: 'finalizada' };
  }

  async heartbeat(claims: IntegracionClaims, codigo: string) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    if (reunion.estado !== 'activa') throw new BadRequestException('La reunión ya finalizó.');
    const participante = await this.prisma.$queryRaw<Array<{ estado: string }>>`
      SELECT estado FROM integraciones_reuniones_participantes
      WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} LIMIT 1
    `;
    if (participante[0]?.estado !== 'participando') throw new ForbiddenException('No estás participando en esta reunión.');
    await this.prisma.$executeRaw`
      UPDATE integraciones_reuniones_participantes SET ultimo_latido = NOW()
      WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} AND estado = 'participando'
    `;
    return { activo: true };
  }

  async enviarSenal(claims: IntegracionClaims, codigo: string, datos: EnviarSenalMeetDto) {
    this.exigirPermiso(claims, 'meet:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    if (reunion.estado !== 'activa') throw new BadRequestException('La reunión ya finalizó.');
    await this.exigirParticipante(proyectoId, reunion.id, usuarioId);
    const destinatarioId = this.idValido(datos.destinatarioId);
    if (destinatarioId === usuarioId) throw new BadRequestException('No puedes enviarte señales a ti mismo.');
    await this.exigirParticipante(proyectoId, reunion.id, destinatarioId);
    const payload = JSON.stringify(datos.payload);
    if (Buffer.byteLength(payload, 'utf8') > 65536) throw new BadRequestException('La señal supera el tamaño máximo permitido.');
    await this.prisma.$executeRaw`
      INSERT INTO integraciones_meet_senales
        (proyecto_id, reunion_id, remitente_usuario_id, destinatario_usuario_id, tipo, payload, creado_en)
      VALUES (${proyectoId}, ${reunion.id}, ${usuarioId}, ${destinatarioId}, ${datos.tipo}, ${payload}, NOW())
    `;
    return { enviado: true };
  }

  async recibirSenales(claims: IntegracionClaims, codigo: string, afterString = '0') {
    this.exigirPermiso(claims, 'meet:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const reunion = await this.obtenerReunion(proyectoId, codigo);
    await this.exigirParticipante(proyectoId, reunion.id, usuarioId);
    if (!/^(0|[1-9]\d*)$/.test(afterString)) throw new BadRequestException('El cursor de señales no es válido.');
    const after = BigInt(afterString);
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; remitente_usuario_id: bigint; tipo: string; payload: string; creado_en: Date }>>`
      SELECT id, remitente_usuario_id, tipo, payload, creado_en
      FROM integraciones_meet_senales
      WHERE proyecto_id = ${proyectoId} AND reunion_id = ${reunion.id}
        AND destinatario_usuario_id = ${usuarioId} AND id > ${after}
        AND creado_en >= COALESCE((SELECT unido_en FROM integraciones_reuniones_participantes
          WHERE reunion_id = ${reunion.id} AND usuario_integracion_id = ${usuarioId} LIMIT 1), creado_en)
      ORDER BY id ASC LIMIT 100
    `;
    return rows.map((row) => ({
      id: row.id.toString(), remitenteId: row.remitente_usuario_id.toString(),
      tipo: row.tipo, payload: JSON.parse(row.payload), creadoEn: row.creado_en,
    }));
  }
}
