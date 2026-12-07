import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { IntegracionClaims } from './integracion.guard';
import { CrearComunidadIntegracionDto } from './dto/crear-comunidad-integracion.dto';
import { CrearCanalIntegracionDto } from './dto/crear-canal-integracion.dto';
import { ActualizarPermisoCanalIntegracionDto } from './dto/actualizar-permiso-canal-integracion.dto';

interface MembershipRow { rol: string; }
interface CommunityRow {
  id: bigint;
  nombre: string;
  descripcion: string | null;
  privacidad: string;
  creado_en: Date;
  total_miembros?: bigint;
  es_miembro?: number | boolean;
  rol?: string | null;
  solicitud_estado?: string | null;
}

@Injectable()
export class IntegracionesComunidadesService {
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

  private async membership(proyectoId: bigint, comunidadId: bigint, usuarioId: bigint): Promise<MembershipRow | null> {
    const rows = await this.prisma.$queryRaw<MembershipRow[]>`
      SELECT m.rol FROM integraciones_miembros_comunidad m
      INNER JOIN integraciones_comunidades c ON c.id = m.comunidad_id AND c.proyecto_id = ${proyectoId}
      WHERE m.comunidad_id = ${comunidadId} AND m.usuario_integracion_id = ${usuarioId}
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  private async exigirComunidad(proyectoId: bigint, comunidadId: bigint) {
    const rows = await this.prisma.$queryRaw<CommunityRow[]>`
      SELECT id, nombre, descripcion, privacidad, creado_en
      FROM integraciones_comunidades
      WHERE id = ${comunidadId} AND proyecto_id = ${proyectoId}
      LIMIT 1
    `;
    if (!rows[0]) throw new NotFoundException('La comunidad no existe en esta aplicación.');
    return rows[0];
  }

  private async exigirAdministracion(proyectoId: bigint, comunidadId: bigint, usuarioId: bigint) {
    const membership = await this.membership(proyectoId, comunidadId, usuarioId);
    if (!membership || !['propietario', 'administrador'].includes(membership.rol)) {
      throw new ForbiddenException('Necesitas ser propietario o administrador de la comunidad.');
    }
    return membership;
  }

  async listar(claims: IntegracionClaims) {
    this.exigirPermiso(claims, 'community:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const rows = await this.prisma.$queryRaw<CommunityRow[]>`
      SELECT c.id, c.nombre, c.descripcion, c.privacidad, c.creado_en,
        COUNT(DISTINCT m2.usuario_integracion_id) AS total_miembros,
        CASE WHEN m.usuario_integracion_id IS NULL THEN 0 ELSE 1 END AS es_miembro,
        m.rol, s.estado AS solicitud_estado
      FROM integraciones_comunidades c
      LEFT JOIN integraciones_miembros_comunidad m
        ON m.comunidad_id = c.id AND m.usuario_integracion_id = ${usuarioId}
      LEFT JOIN integraciones_solicitudes_comunidad s
        ON s.comunidad_id = c.id AND s.usuario_integracion_id = ${usuarioId} AND s.proyecto_id = c.proyecto_id
      LEFT JOIN integraciones_miembros_comunidad m2 ON m2.comunidad_id = c.id
      WHERE c.proyecto_id = ${proyectoId}
        AND (c.privacidad = 'publica' OR m.usuario_integracion_id IS NOT NULL OR s.estado = 'pendiente')
      GROUP BY c.id, c.nombre, c.descripcion, c.privacidad, c.creado_en, m.usuario_integracion_id, m.rol, s.estado
      ORDER BY es_miembro DESC, c.nombre ASC
      LIMIT 100
    `;
    return rows.map((row) => ({
      id: row.id.toString(), nombre: row.nombre, descripcion: row.descripcion,
      privacidad: row.privacidad, creadoEn: row.creado_en,
      totalMiembros: Number(row.total_miembros ?? 0), esMiembro: Boolean(row.es_miembro), rol: row.rol ?? null,
      solicitudEstado: row.solicitud_estado ?? null,
    }));
  }

  async crear(claims: IntegracionClaims, datos: CrearComunidadIntegracionDto) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const nombre = datos.nombre.trim();
    if (nombre.length < 2) throw new BadRequestException('El nombre de la comunidad es demasiado corto.');
    const comunidadId = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO integraciones_comunidades
          (proyecto_id, nombre, descripcion, privacidad, creador_usuario_id, creado_en, actualizado_en)
        VALUES (${proyectoId}, ${nombre}, ${datos.descripcion?.trim() || null}, ${datos.privacidad ?? 'publica'}, ${usuarioId}, NOW(), NOW())
      `;
      const inserted = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
      const id = inserted[0].id;
      await tx.$executeRaw`
        INSERT INTO integraciones_miembros_comunidad (comunidad_id, usuario_integracion_id, rol, unido_en)
        VALUES (${id}, ${usuarioId}, 'propietario', NOW())
      `;
      await tx.$executeRaw`
        INSERT INTO integraciones_canales (proyecto_id, comunidad_id, nombre, descripcion, tipo, orden, creado_por, creado_en)
        VALUES (${proyectoId}, ${id}, 'general', 'Canal general de la comunidad', 'texto', 0, ${usuarioId}, NOW())
      `;
      const channel = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
      await tx.$executeRaw`
        INSERT INTO integraciones_permisos_canal (canal_id, rol, puede_ver, puede_escribir, puede_administrar)
        VALUES (${channel[0].id}, 'propietario', TRUE, TRUE, TRUE),
               (${channel[0].id}, 'administrador', TRUE, TRUE, TRUE),
               (${channel[0].id}, 'miembro', TRUE, TRUE, FALSE)
      `;
      return id;
    });
    return this.obtener(claims, comunidadId.toString());
  }

  async obtener(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const comunidad = await this.exigirComunidad(proyectoId, comunidadId);
    const membership = await this.membership(proyectoId, comunidadId, usuarioId);
    if (comunidad.privacidad === 'privada' && !membership) throw new NotFoundException('La comunidad no existe o no tienes acceso.');
    const totals = await this.prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COUNT(*) AS total FROM integraciones_miembros_comunidad WHERE comunidad_id = ${comunidadId}
    `;
    return {
      id: comunidad.id.toString(), nombre: comunidad.nombre, descripcion: comunidad.descripcion,
      privacidad: comunidad.privacidad, creadoEn: comunidad.creado_en,
      totalMiembros: Number(totals[0]?.total ?? 0), esMiembro: Boolean(membership), rol: membership?.rol ?? null,
    };
  }

  async unirse(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const comunidad = await this.exigirComunidad(proyectoId, comunidadId);
    if (await this.membership(proyectoId, comunidadId, usuarioId)) return { estado: 'miembro', mensaje: 'Ya perteneces a esta comunidad.' };
    if (comunidad.privacidad === 'privada') {
      const solicitud = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT IGNORE INTO integraciones_solicitudes_comunidad
            (proyecto_id, comunidad_id, usuario_integracion_id, estado, creado_en)
          VALUES (${proyectoId}, ${comunidadId}, ${usuarioId}, 'pendiente', NOW())
        `;
        const filas = await tx.$queryRaw<Array<{ id: bigint; estado: string }>>`
          SELECT id, estado FROM integraciones_solicitudes_comunidad
          WHERE proyecto_id = ${proyectoId} AND comunidad_id = ${comunidadId}
            AND usuario_integracion_id = ${usuarioId} LIMIT 1
        `;
        if (filas[0]?.estado === 'rechazada') {
          await tx.$executeRaw`
            UPDATE integraciones_solicitudes_comunidad
            SET estado = 'pendiente', creado_en = NOW(), respondido_en = NULL
            WHERE id = ${filas[0].id} AND proyecto_id = ${proyectoId}
          `;
          return 'pendiente';
        }
        return filas[0]?.estado ?? 'pendiente';
      });
      const mensaje = solicitud === 'pendiente'
        ? 'La comunidad es privada. Tu solicitud está pendiente de aprobación.'
        : solicitud === 'aceptada'
          ? 'Tu solicitud ya fue aceptada.'
          : 'Tu solicitud ya fue respondida.';
      return { estado: solicitud, mensaje };
    }
    await this.prisma.$executeRaw`
      INSERT IGNORE INTO integraciones_miembros_comunidad (comunidad_id, usuario_integracion_id, rol, unido_en)
      VALUES (${comunidadId}, ${usuarioId}, 'miembro', NOW())
    `;
    return { estado: 'miembro', mensaje: 'Te has unido a la comunidad.' };
  }

  async salir(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const membership = await this.membership(proyectoId, comunidadId, usuarioId);
    if (!membership) throw new NotFoundException('No perteneces a esta comunidad.');
    if (membership.rol === 'propietario') throw new ForbiddenException('El propietario debe transferir la propiedad o eliminar la comunidad antes de salir.');
    await this.prisma.$executeRaw`
      DELETE m FROM integraciones_miembros_comunidad m
      INNER JOIN integraciones_comunidades c ON c.id = m.comunidad_id AND c.proyecto_id = ${proyectoId}
      WHERE m.comunidad_id = ${comunidadId} AND m.usuario_integracion_id = ${usuarioId}
    `;
    return { estado: 'saliste', comunidadId: comunidadId.toString() };
  }

  async listarCanales(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    await this.exigirComunidad(proyectoId, comunidadId);
    const membership = await this.membership(proyectoId, comunidadId, usuarioId);
    if (!membership) throw new ForbiddenException('Debes pertenecer a la comunidad para consultar sus canales.');
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; nombre: string; descripcion: string | null; tipo: string; orden: number; puede_escribir: number | boolean }>>`
      SELECT c.id, c.nombre, c.descripcion, c.tipo, c.orden, p.puede_escribir
      FROM integraciones_canales c
      LEFT JOIN integraciones_permisos_canal p ON p.canal_id = c.id AND p.rol = ${membership.rol}
      WHERE c.proyecto_id = ${proyectoId} AND c.comunidad_id = ${comunidadId} AND COALESCE(p.puede_ver, FALSE) = TRUE
      ORDER BY c.orden ASC, c.id ASC
    `;
    return rows.map((row) => ({ id: row.id.toString(), nombre: row.nombre, descripcion: row.descripcion, tipo: row.tipo, orden: row.orden, puedeEscribir: Boolean(row.puede_escribir) }));
  }

  async crearCanal(claims: IntegracionClaims, comunidadIdString: string, datos: CrearCanalIntegracionDto) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    await this.exigirComunidad(proyectoId, comunidadId);
    await this.exigirAdministracion(proyectoId, comunidadId, usuarioId);
    const nombre = datos.nombre.trim();
    const canalId = await this.prisma.$transaction(async (tx) => {
      const maximos = await tx.$queryRaw<Array<{ siguiente: number }>>`
        SELECT COALESCE(MAX(orden), -1) + 1 AS siguiente FROM integraciones_canales
        WHERE proyecto_id = ${proyectoId} AND comunidad_id = ${comunidadId}
      `;
      await tx.$executeRaw`
        INSERT INTO integraciones_canales
          (proyecto_id, comunidad_id, nombre, descripcion, tipo, orden, creado_por, creado_en)
        VALUES (${proyectoId}, ${comunidadId}, ${nombre}, ${datos.descripcion?.trim() || null}, ${datos.tipo ?? 'texto'}, ${maximos[0].siguiente}, ${usuarioId}, NOW())
      `;
      const inserted = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
      await tx.$executeRaw`
        INSERT INTO integraciones_permisos_canal (canal_id, rol, puede_ver, puede_escribir, puede_administrar)
        VALUES (${inserted[0].id}, 'propietario', TRUE, TRUE, TRUE),
               (${inserted[0].id}, 'administrador', TRUE, TRUE, TRUE),
               (${inserted[0].id}, 'miembro', TRUE, ${datos.tipo !== 'anuncios'}, FALSE)
      `;
      return inserted[0].id;
    });
    return { id: canalId.toString(), nombre, tipo: datos.tipo ?? 'texto', puedeEscribir: true };
  }

  async listarPermisosCanal(claims: IntegracionClaims, canalIdString: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const canalId = this.idValido(canalIdString);
    const rows = await this.prisma.$queryRaw<Array<{ comunidad_id: bigint }>>`
      SELECT comunidad_id FROM integraciones_canales
      WHERE id = ${canalId} AND proyecto_id = ${proyectoId} LIMIT 1
    `;
    if (!rows[0]) throw new NotFoundException('El canal no existe en esta aplicación.');
    await this.exigirAdministracion(proyectoId, rows[0].comunidad_id, usuarioId);
    const permisos = await this.prisma.$queryRaw<Array<{ rol: string; puede_ver: number | boolean; puede_escribir: number | boolean; puede_administrar: number | boolean }>>`
      SELECT rol, puede_ver, puede_escribir, puede_administrar
      FROM integraciones_permisos_canal WHERE canal_id = ${canalId}
      ORDER BY FIELD(rol, 'propietario', 'administrador', 'miembro')
    `;
    return permisos.map((item) => ({
      rol: item.rol, puedeVer: Boolean(item.puede_ver),
      puedeEscribir: Boolean(item.puede_escribir), puedeAdministrar: Boolean(item.puede_administrar),
    }));
  }

  async actualizarPermisoCanal(claims: IntegracionClaims, canalIdString: string, datos: ActualizarPermisoCanalIntegracionDto) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const canalId = this.idValido(canalIdString);
    const canales = await this.prisma.$queryRaw<Array<{ comunidad_id: bigint }>>`
      SELECT comunidad_id FROM integraciones_canales
      WHERE id = ${canalId} AND proyecto_id = ${proyectoId} LIMIT 1
    `;
    if (!canales[0]) throw new NotFoundException('El canal no existe en esta aplicación.');
    await this.exigirAdministracion(proyectoId, canales[0].comunidad_id, usuarioId);
    const actual = await this.prisma.$queryRaw<Array<{ puede_ver: number | boolean; puede_escribir: number | boolean; puede_administrar: number | boolean }>>`
      SELECT puede_ver, puede_escribir, puede_administrar
      FROM integraciones_permisos_canal WHERE canal_id = ${canalId} AND rol = ${datos.rol} LIMIT 1
    `;
    const valores = {
      puedeVer: datos.puedeVer ?? Boolean(actual[0]?.puede_ver ?? true),
      puedeEscribir: datos.puedeEscribir ?? Boolean(actual[0]?.puede_escribir ?? true),
      puedeAdministrar: datos.puedeAdministrar ?? Boolean(actual[0]?.puede_administrar ?? false),
    };
    await this.prisma.$executeRaw`
      INSERT INTO integraciones_permisos_canal
        (canal_id, rol, puede_ver, puede_escribir, puede_administrar)
      VALUES (${canalId}, ${datos.rol}, ${valores.puedeVer}, ${valores.puedeEscribir}, ${valores.puedeAdministrar})
      ON DUPLICATE KEY UPDATE
        puede_ver = VALUES(puede_ver),
        puede_escribir = VALUES(puede_escribir),
        puede_administrar = VALUES(puede_administrar)
    `;
    return { canalId: canalId.toString(), rol: datos.rol, ...valores };
  }

  async eliminar(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const membership = await this.membership(proyectoId, comunidadId, usuarioId);
    if (!membership) throw new NotFoundException('La comunidad no existe o no tienes acceso.');
    if (membership.rol !== 'propietario') throw new ForbiddenException('Solo el propietario puede eliminar la comunidad.');
    await this.prisma.$executeRaw`
      DELETE FROM integraciones_comunidades
      WHERE id = ${comunidadId} AND proyecto_id = ${proyectoId}
    `;
    return { comunidadId: comunidadId.toString(), eliminada: true };
  }

  private async contextoCanal(proyectoId: bigint, usuarioId: bigint, canalId: bigint) {
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; comunidad_id: bigint; rol: string; puede_ver: number | boolean; puede_escribir: number | boolean }>>`
      SELECT c.id, c.comunidad_id, m.rol, p.puede_ver, p.puede_escribir
      FROM integraciones_canales c
      INNER JOIN integraciones_comunidades co ON co.id = c.comunidad_id AND co.proyecto_id = ${proyectoId}
      INNER JOIN integraciones_miembros_comunidad m ON m.comunidad_id = co.id AND m.usuario_integracion_id = ${usuarioId}
      LEFT JOIN integraciones_permisos_canal p ON p.canal_id = c.id AND p.rol = m.rol
      WHERE c.id = ${canalId} AND c.proyecto_id = ${proyectoId}
      LIMIT 1
    `;
    if (!rows[0]) throw new NotFoundException('El canal no existe o no tienes acceso.');
    if (!rows[0].puede_ver) throw new ForbiddenException('No tienes permiso para consultar este canal.');
    return rows[0];
  }

  async listarMensajesCanal(claims: IntegracionClaims, canalIdString: string) {
    this.exigirPermiso(claims, 'community:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const canalId = this.idValido(canalIdString);
    await this.contextoCanal(proyectoId, usuarioId, canalId);
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; contenido: string; creado_en: Date; usuario_integracion_id: bigint; nombre: string }>>`
      SELECT m.id, m.contenido, m.creado_en, m.usuario_integracion_id, u.nombre
      FROM integraciones_mensajes_canal m
      INNER JOIN integraciones_usuarios u ON u.id = m.usuario_integracion_id AND u.proyecto_id = m.proyecto_id
      WHERE m.proyecto_id = ${proyectoId} AND m.canal_id = ${canalId}
      ORDER BY m.id DESC LIMIT 100
    `;
    return rows.reverse().map((row) => ({ id: row.id.toString(), contenido: row.contenido, creadoEn: row.creado_en, autor: { id: row.usuario_integracion_id.toString(), nombre: row.nombre }, propio: row.usuario_integracion_id === usuarioId }));
  }

  async crearMensajeCanal(claims: IntegracionClaims, canalIdString: string, contenidoRaw: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const canalId = this.idValido(canalIdString);
    const contenido = (contenidoRaw ?? '').trim();
    if (!contenido) throw new BadRequestException('El mensaje no puede estar vacío.');
    if (contenido.length > 5000) throw new BadRequestException('El mensaje supera el límite de 5000 caracteres.');
    const contexto = await this.contextoCanal(proyectoId, usuarioId, canalId);
    if (!contexto.puede_escribir) throw new ForbiddenException('No tienes permiso para escribir en este canal.');
    const message = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO integraciones_mensajes_canal (proyecto_id, canal_id, usuario_integracion_id, contenido, creado_en)
        VALUES (${proyectoId}, ${canalId}, ${usuarioId}, ${contenido}, NOW())
      `;
      const rows = await tx.$queryRaw<Array<{ id: bigint; creado_en: Date }>>`SELECT id, creado_en FROM integraciones_mensajes_canal WHERE id = LAST_INSERT_ID() LIMIT 1`;
      await tx.$executeRaw`UPDATE integraciones_comunidades SET actualizado_en = NOW() WHERE id = ${contexto.comunidad_id} AND proyecto_id = ${proyectoId}`;
      return rows[0];
    });
    return { id: message.id.toString(), contenido, creadoEn: message.creado_en, autor: { id: usuarioId.toString() } };
  }

  async listarMiembros(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:read');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    await this.exigirComunidad(proyectoId, comunidadId);
    if (!(await this.membership(proyectoId, comunidadId, usuarioId))) throw new ForbiddenException('Debes pertenecer a la comunidad.');
    const rows = await this.prisma.$queryRaw<Array<{ usuario_integracion_id: bigint; usuario_externo_id: string; nombre: string; foto_url: string | null; rol: string; unido_en: Date }>>`
      SELECT m.usuario_integracion_id, u.usuario_externo_id, u.nombre, u.foto_url, m.rol, m.unido_en
      FROM integraciones_miembros_comunidad m
      INNER JOIN integraciones_usuarios u ON u.id = m.usuario_integracion_id
      WHERE m.comunidad_id = ${comunidadId} AND u.proyecto_id = ${proyectoId}
      ORDER BY FIELD(m.rol, 'propietario', 'administrador', 'miembro'), u.nombre ASC
      LIMIT 200
    `;
    return rows.map((row) => ({ usuarioExternoId: row.usuario_externo_id, nombre: row.nombre, fotoUrl: row.foto_url, rol: row.rol, unidoEn: row.unido_en }));
  }

  async actualizarRolMiembro(claims: IntegracionClaims, comunidadIdString: string, externalUserId: string, rol: 'administrador' | 'miembro') {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const externalId = externalUserId.trim();
    if (!externalId || externalId.length > 120) throw new BadRequestException('El identificador externo no es válido.');
    const caller = await this.membership(proyectoId, comunidadId, usuarioId);
    if (caller?.rol !== 'propietario') throw new ForbiddenException('Solo el propietario puede asignar administradores.');
    const target = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT u.id FROM integraciones_usuarios u
      INNER JOIN integraciones_miembros_comunidad m ON m.usuario_integracion_id = u.id
      INNER JOIN integraciones_comunidades c ON c.id = m.comunidad_id AND c.proyecto_id = ${proyectoId}
      WHERE c.id = ${comunidadId} AND u.proyecto_id = ${proyectoId}
        AND u.usuario_externo_id = ${externalId} LIMIT 1
    `;
    if (!target[0]) throw new NotFoundException('El usuario no pertenece a esta comunidad.');
    if (target[0].id === usuarioId) throw new BadRequestException('No puedes modificar el rol del propietario.');
    await this.prisma.$executeRaw`
      UPDATE integraciones_miembros_comunidad
      SET rol = ${rol}
      WHERE comunidad_id = ${comunidadId} AND usuario_integracion_id = ${target[0].id}
    `;
    return { comunidadId: comunidadId.toString(), usuarioExternoId: externalId, rol };
  }

  async listarSolicitudes(claims: IntegracionClaims, comunidadIdString: string) {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    await this.exigirComunidad(proyectoId, comunidadId);
    await this.exigirAdministracion(proyectoId, comunidadId, usuarioId);
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; usuario_integracion_id: bigint; nombre: string; correo: string | null; creado_en: Date }>>`
      SELECT s.id, s.usuario_integracion_id, u.nombre, u.correo, s.creado_en
      FROM integraciones_solicitudes_comunidad s
      INNER JOIN integraciones_usuarios u ON u.id = s.usuario_integracion_id AND u.proyecto_id = s.proyecto_id
      WHERE s.proyecto_id = ${proyectoId} AND s.comunidad_id = ${comunidadId} AND s.estado = 'pendiente'
      ORDER BY s.creado_en ASC LIMIT 100
    `;
    return rows.map((row) => ({ id: row.id.toString(), usuarioId: row.usuario_integracion_id.toString(), nombre: row.nombre, correo: row.correo, creadoEn: row.creado_en }));
  }

  async responderSolicitud(claims: IntegracionClaims, comunidadIdString: string, solicitudIdString: string, estado: 'aceptada' | 'rechazada') {
    this.exigirPermiso(claims, 'community:write');
    const { proyectoId, usuarioId } = this.ids(claims);
    const comunidadId = this.idValido(comunidadIdString);
    const solicitudId = this.idValido(solicitudIdString);
    await this.exigirAdministracion(proyectoId, comunidadId, usuarioId);
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ usuario_integracion_id: bigint }>>`
        SELECT usuario_integracion_id FROM integraciones_solicitudes_comunidad
        WHERE id = ${solicitudId} AND proyecto_id = ${proyectoId} AND comunidad_id = ${comunidadId} AND estado = 'pendiente'
        LIMIT 1
      `;
      if (!rows[0]) throw new NotFoundException('La solicitud no existe o ya fue respondida.');
      await tx.$executeRaw`
        UPDATE integraciones_solicitudes_comunidad SET estado = ${estado}, respondido_en = NOW()
        WHERE id = ${solicitudId} AND proyecto_id = ${proyectoId}
      `;
      if (estado === 'aceptada') {
        await tx.$executeRaw`
          INSERT IGNORE INTO integraciones_miembros_comunidad (comunidad_id, usuario_integracion_id, rol, unido_en)
          VALUES (${comunidadId}, ${rows[0].usuario_integracion_id}, 'miembro', NOW())
        `;
      }
      return rows[0];
    });
    return { solicitudId: solicitudId.toString(), usuarioId: result.usuario_integracion_id.toString(), estado };
  }
}
