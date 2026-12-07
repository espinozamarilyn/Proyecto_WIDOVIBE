import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EventosSistemaService } from '../admin/eventos-sistema.service';
import { CrearSesionIntegracionDto } from './dto/crear-sesion-integracion.dto';
import { CrearConversacionIntegracionDto } from './dto/crear-conversacion-integracion.dto';
import { CrearMensajeIntegracionDto } from './dto/crear-mensaje-integracion.dto';
import { IntegracionClaims } from './integracion.guard';

interface ProyectoIntegradoRow {
  id: bigint;
  identificador: string;
  nombre: string;
  client_id: string;
  secreto_hash: string;
  estado: string;
  origen_permitido: string;
}
interface IntegracionUsuarioRow {
  id: bigint;
  usuario_externo_id: string;
  nombre: string;
  correo: string | null;
  foto_url: string | null;
  creado_en: Date;
}

@Injectable()
export class IntegracionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly eventos: EventosSistemaService,
  ) {}

  private async permisos(proyectoId: bigint): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ permiso: string }>>`
      SELECT permiso FROM proyectos_integrados_permisos WHERE proyecto_id = ${proyectoId}
    `;
    return rows.map((item) => item.permiso);
  }

  private exigirPermiso(claims: IntegracionClaims, permiso: string): void {
    if (!claims.scopes?.includes(permiso)) throw new ForbiddenException(`La aplicación no tiene el permiso ${permiso}.`);
  }

  async emitirTokenCliente(clientId: string, clientSecret: string, origin?: string) {
    const proyectos = await this.prisma.$queryRaw<ProyectoIntegradoRow[]>`
      SELECT id, identificador, nombre, client_id, secreto_hash, estado, origen_permitido
      FROM proyectos_integrados WHERE client_id = ${clientId} LIMIT 1
    `;
    const proyecto = proyectos[0];
    if (!proyecto || proyecto.estado !== 'activo') throw new UnauthorizedException('Credenciales de aplicación incorrectas.');
    const origenesPermitidos = proyecto.origen_permitido.split(',').map((item) => item.trim()).filter(Boolean);
    if (origin && !origenesPermitidos.includes(origin)) throw new ForbiddenException('El origen no está autorizado para esta aplicación.');
    const hashRecibido = createHash('sha256').update(clientSecret).digest();
    const hashGuardado = Buffer.from(proyecto.secreto_hash, 'hex');
    if (hashRecibido.length !== hashGuardado.length || !timingSafeEqual(hashRecibido, hashGuardado)) {
      throw new UnauthorizedException('Credenciales de aplicación incorrectas.');
    }
    const scopes = await this.permisos(proyecto.id);
    const accessToken = await this.jwt.signAsync(
      { typ: 'integration_client', projectId: proyecto.id.toString(), scopes },
      { expiresIn: '10m' },
    );
    await this.eventos.registrar({ categoria: 'conexion', nivel: 'info', origen: 'integraciones', codigo: 'token_cliente_emitido', detalle: `Se emitió una credencial temporal para ${proyecto.nombre}.` });
    return { accessToken, tokenType: 'Bearer', expiresIn: 600, proyecto: { identificador: proyecto.identificador, nombre: proyecto.nombre } };
  }

  async crearSesion(claims: IntegracionClaims, datos: CrearSesionIntegracionDto) {
    this.exigirPermiso(claims, 'session:create');
    const proyectoId = BigInt(claims.projectId);
    const externoId = datos.usuarioExternoId.trim();
    await this.prisma.$executeRaw`
      INSERT INTO integraciones_usuarios
        (proyecto_id, usuario_externo_id, nombre, correo, foto_url, creado_en, actualizado_en)
      VALUES
        (${proyectoId}, ${externoId}, ${datos.nombre.trim()}, ${datos.correo?.trim().toLowerCase() || null}, ${datos.fotoUrl?.trim() || null}, NOW(), NOW())
      ON DUPLICATE KEY UPDATE
        nombre = VALUES(nombre), correo = VALUES(correo), foto_url = VALUES(foto_url), actualizado_en = NOW()
    `;
    const usuarios = await this.prisma.$queryRaw<IntegracionUsuarioRow[]>`
      SELECT id, usuario_externo_id, nombre, correo, foto_url, creado_en
      FROM integraciones_usuarios
      WHERE proyecto_id = ${proyectoId} AND usuario_externo_id = ${externoId}
      LIMIT 1
    `;
    const identidad = usuarios[0];
    if (!identidad) throw new UnauthorizedException('No se pudo registrar la identidad externa.');
    const sessionToken = await this.jwt.signAsync({
      typ: 'integration_user', projectId: proyectoId.toString(),
      integrationUserId: identidad.id.toString(), externalUserId: identidad.usuario_externo_id, scopes: claims.scopes,
    }, { expiresIn: '1h' });
    return { sessionToken, tokenType: 'Bearer', expiresIn: 3600, usuario: this.serializarUsuario(identidad) };
  }

  async obtenerPerfil(claims: IntegracionClaims) {
    this.exigirPermiso(claims, 'profile:read');
    const usuarios = await this.prisma.$queryRaw<IntegracionUsuarioRow[]>`
      SELECT id, usuario_externo_id, nombre, correo, foto_url, creado_en
      FROM integraciones_usuarios
      WHERE id = ${BigInt(claims.integrationUserId!)} AND proyecto_id = ${BigInt(claims.projectId)}
      LIMIT 1
    `;
    if (!usuarios[0]) throw new NotFoundException('La identidad integrada no existe.');
    return this.serializarUsuario(usuarios[0]);
  }

  async buscarUsuarios(claims: IntegracionClaims, busquedaRaw = '') {
    this.exigirPermiso(claims, 'chat:read');
    const busqueda = busquedaRaw.trim();
    if (busqueda.length < 2 || busqueda.length > 80) throw new BadRequestException('La búsqueda debe contener entre 2 y 80 caracteres.');
    const proyectoId = BigInt(claims.projectId);
    const usuarioId = BigInt(claims.integrationUserId!);
    const termino = `%${busqueda.replace(/[\\%_]/g, (caracter) => `\\${caracter}`)}%`;
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint; usuario_externo_id: string; nombre: string; foto_url: string | null }>>`
      SELECT id, usuario_externo_id, nombre, foto_url
      FROM integraciones_usuarios
      WHERE proyecto_id = ${proyectoId} AND id <> ${usuarioId}
        AND (nombre LIKE ${termino} OR usuario_externo_id LIKE ${termino})
      ORDER BY nombre ASC LIMIT 20
    `;
    return rows.map((row) => ({ usuarioExternoId: row.usuario_externo_id, nombre: row.nombre, fotoUrl: row.foto_url }));
  }

  async listarConversaciones(claims: IntegracionClaims) {
    this.exigirPermiso(claims, 'chat:read');
    const proyectoId = BigInt(claims.projectId);
    const usuarioId = BigInt(claims.integrationUserId!);
    const items = await this.prisma.$queryRaw<Array<{
      id: bigint; asunto: string | null; tipo: string; estado: string; creado_en: Date;
      actualizado_en: Date; total_mensajes: bigint; ultimo_mensaje: string | null; participantes_nombres: string | null;
    }>>`
      SELECT DISTINCT c.id, c.asunto, c.tipo, c.estado, c.creado_en, c.actualizado_en,
        (SELECT COUNT(*) FROM integraciones_mensajes m
          WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id) AS total_mensajes,
        (SELECT m.contenido FROM integraciones_mensajes m
          WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id
          ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje,
        (SELECT GROUP_CONCAT(u.nombre ORDER BY u.nombre SEPARATOR ', ')
          FROM integraciones_participantes_conversacion px
          INNER JOIN integraciones_usuarios u ON u.id = px.usuario_integracion_id AND u.proyecto_id = c.proyecto_id
          WHERE px.conversacion_id = c.id AND px.usuario_integracion_id <> ${usuarioId}) AS participantes_nombres
      FROM integraciones_conversaciones c
      LEFT JOIN integraciones_participantes_conversacion p
        ON p.conversacion_id = c.id AND p.usuario_integracion_id = ${usuarioId}
      WHERE c.proyecto_id = ${proyectoId}
        AND (c.usuario_integracion_id = ${usuarioId} OR p.usuario_integracion_id IS NOT NULL)
      ORDER BY c.actualizado_en DESC, c.id DESC LIMIT 50
    `;
    return items.map((item) => ({
      id: item.id.toString(), asunto: item.asunto, tipo: item.tipo, estado: item.estado,
      creadoEn: item.creado_en, actualizadoEn: item.actualizado_en,
      totalMensajes: Number(item.total_mensajes), ultimoMensaje: item.ultimo_mensaje, participantesNombres: item.participantes_nombres,
    }));
  }

  async crearConversacion(claims: IntegracionClaims, datos: CrearConversacionIntegracionDto) {
    this.exigirPermiso(claims, 'chat:write');
    const proyectoId = BigInt(claims.projectId);
    const usuarioId = BigInt(claims.integrationUserId!);
    const idsExternos = [...new Set((datos.participantesUsuarioExternoIds ?? []).map((id) => id.trim()).filter(Boolean))];
    const internos: bigint[] = [];
    const nombresParticipantes: string[] = [];
    if (idsExternos.length) {
      const usuarios = await this.prisma.$queryRaw<Array<{ id: bigint; usuario_externo_id: string; nombre: string }>>`
        SELECT id, usuario_externo_id, nombre FROM integraciones_usuarios
        WHERE proyecto_id = ${proyectoId} AND usuario_externo_id IN (${Prisma.join(idsExternos)})
      `;
      const encontrados = new Set(usuarios.map((usuario) => usuario.usuario_externo_id));
      const faltantes = idsExternos.filter((id) => !encontrados.has(id));
      if (faltantes.length) throw new BadRequestException(`No se encontraron usuarios del proyecto: ${faltantes.join(', ')}. Deben haber iniciado sesión al menos una vez.`);
      internos.push(...usuarios.filter((u) => u.id !== usuarioId).map((u) => u.id));
      nombresParticipantes.push(...usuarios.filter((u) => u.id !== usuarioId).map((u) => u.nombre));
    }
    if (internos.length > 49) throw new BadRequestException('Una conversación admite como máximo 50 participantes.');
    const tipo = internos.length === 0 ? 'soporte' : internos.length === 1 ? 'individual' : 'grupal';
    const nombres = nombresParticipantes.join(', ');
    const asunto = datos.asunto?.trim() || (tipo === 'soporte' ? 'Atención de Wydovibe' : tipo === 'individual' ? `Chat con ${nombres}` : `Grupo: ${nombres.slice(0, 130)}`);
    const id = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO integraciones_conversaciones
          (proyecto_id, usuario_integracion_id, asunto, tipo, estado, creado_en, actualizado_en)
        VALUES (${proyectoId}, ${usuarioId}, ${asunto}, ${tipo}, 'abierta', NOW(), NOW())
      `;
      const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
      const conversationId = rows[0].id;
      const participantIds = [usuarioId, ...internos];
      for (const participantId of participantIds) {
        await tx.$executeRaw`
          INSERT IGNORE INTO integraciones_participantes_conversacion
            (conversacion_id, usuario_integracion_id, unido_en)
          VALUES (${conversationId}, ${participantId}, NOW())
        `;
      }
      return conversationId;
    });
    return { id: id.toString(), asunto, tipo, estado: 'abierta', creadoEn: new Date(), participantesUsuarioExternoIds: [claims.externalUserId ?? '', ...idsExternos] };
  }

  private async exigirParticipacionConversacion(proyectoId: bigint, conversacionId: bigint, usuarioId: bigint) {
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT c.id FROM integraciones_conversaciones c
      LEFT JOIN integraciones_participantes_conversacion p
        ON p.conversacion_id = c.id AND p.usuario_integracion_id = ${usuarioId}
      WHERE c.id = ${conversacionId} AND c.proyecto_id = ${proyectoId}
        AND (c.usuario_integracion_id = ${usuarioId} OR p.usuario_integracion_id IS NOT NULL)
      LIMIT 1
    `;
    if (!rows.length) throw new NotFoundException('La conversación no existe o no formas parte de ella.');
  }

  async listarMensajes(claims: IntegracionClaims, conversacionId: string) {
    this.exigirPermiso(claims, 'chat:read');
    const id = this.idValido(conversacionId);
    const proyectoId = BigInt(claims.projectId);
    const usuarioId = BigInt(claims.integrationUserId!);
    await this.exigirParticipacionConversacion(proyectoId, id, usuarioId);
    const mensajes = await this.prisma.$queryRaw<Array<{ id: bigint; autor_tipo: string; usuario_integracion_id: bigint; autor_nombre: string | null; autor_externo_id: string | null; contenido: string; creado_en: Date }>>`
      SELECT m.id, m.autor_tipo, m.usuario_integracion_id, u.nombre AS autor_nombre, u.usuario_externo_id AS autor_externo_id, m.contenido, m.creado_en
      FROM integraciones_mensajes m
      LEFT JOIN integraciones_usuarios u ON u.id = m.usuario_integracion_id AND u.proyecto_id = m.proyecto_id
      WHERE m.proyecto_id = ${proyectoId} AND m.conversacion_id = ${id}
      ORDER BY m.id ASC LIMIT 500
    `;
    return mensajes.map((item) => ({
      id: item.id.toString(), autor: item.autor_tipo,
      autorUsuarioExternoId: item.autor_externo_id, autorNombre: item.autor_tipo === 'aplicacion' ? 'Soporte' : (item.autor_nombre ?? 'Participante'),
      propio: item.autor_tipo !== 'aplicacion' && item.usuario_integracion_id === usuarioId,
      contenido: item.contenido, creadoEn: item.creado_en,
    }));
  }

  async crearMensaje(claims: IntegracionClaims, conversacionId: string, datos: CrearMensajeIntegracionDto) {
    this.exigirPermiso(claims, 'chat:write');
    const id = this.idValido(conversacionId);
    const contenido = datos.contenido.trim();
    if (!contenido) throw new BadRequestException('El mensaje no puede estar vacío.');
    const limites = await this.prisma.configuracion_sistema.findUnique({ where: { id: 1 }, select: { maximo_caracteres_mensaje: true } });
    const maximo = limites?.maximo_caracteres_mensaje ?? 5000;
    if (contenido.length > maximo) throw new BadRequestException(`El mensaje supera el límite de ${maximo} caracteres.`);
    const proyectoId = BigInt(claims.projectId);
    const usuarioId = BigInt(claims.integrationUserId!);
    const mensaje = await this.prisma.$transaction(async (tx) => {
      const conversacion = await tx.$queryRaw<Array<{ id: bigint; estado: string }>>`
        SELECT c.id, c.estado FROM integraciones_conversaciones c
        LEFT JOIN integraciones_participantes_conversacion p
          ON p.conversacion_id = c.id AND p.usuario_integracion_id = ${usuarioId}
        WHERE c.id = ${id} AND c.proyecto_id = ${proyectoId}
          AND (c.usuario_integracion_id = ${usuarioId} OR p.usuario_integracion_id IS NOT NULL)
        LIMIT 1
      `;
      if (!conversacion.length || conversacion[0].estado !== 'abierta') throw new NotFoundException('La conversación no existe, está cerrada o no formas parte de ella.');
      await tx.$executeRaw`
        INSERT INTO integraciones_mensajes (proyecto_id, conversacion_id, usuario_integracion_id, autor_tipo, contenido, creado_en)
        VALUES (${proyectoId}, ${id}, ${usuarioId}, 'usuario', ${contenido}, NOW())
      `;
      const rows = await tx.$queryRaw<Array<{ id: bigint; creado_en: Date }>>`SELECT id, creado_en FROM integraciones_mensajes WHERE id = LAST_INSERT_ID() LIMIT 1`;
      await tx.$executeRaw`UPDATE integraciones_conversaciones SET actualizado_en = NOW() WHERE id = ${id} AND proyecto_id = ${proyectoId}`;
      return rows[0];
    });
    const nombre = await this.prisma.$queryRaw<Array<{ nombre: string }>>`SELECT nombre FROM integraciones_usuarios WHERE id = ${usuarioId} AND proyecto_id = ${proyectoId} LIMIT 1`;
    return { id: mensaje.id.toString(), autor: 'usuario', autorUsuarioExternoId: claims.externalUserId, autorNombre: nombre[0]?.nombre ?? 'Tú', propio: true, contenido, creadoEn: mensaje.creado_en };
  }

  async crearRespuestaAplicacion(claims: IntegracionClaims, conversacionId: string, datos: CrearMensajeIntegracionDto) {
    this.exigirPermiso(claims, 'chat:reply');
    const id = this.idValido(conversacionId);
    const contenido = datos.contenido.trim();
    if (!contenido) throw new BadRequestException('La respuesta no puede estar vacía.');
    const proyectoId = BigInt(claims.projectId);
    const conversacion = await this.prisma.$queryRaw<Array<{ id: bigint; usuario_integracion_id: bigint }>>`
      SELECT id, usuario_integracion_id FROM integraciones_conversaciones
      WHERE id = ${id} AND proyecto_id = ${proyectoId} AND tipo = 'soporte' AND estado = 'abierta' LIMIT 1
    `;
    if (!conversacion.length) throw new NotFoundException('La conversación no existe o está cerrada.');
    const limites = await this.prisma.configuracion_sistema.findUnique({ where: { id: 1 }, select: { maximo_caracteres_mensaje: true } });
    const maximo = limites?.maximo_caracteres_mensaje ?? 5000;
    if (contenido.length > maximo) throw new BadRequestException(`La respuesta supera el límite de ${maximo} caracteres.`);
    const usuarioId = conversacion[0].usuario_integracion_id;
    const mensaje = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO integraciones_mensajes (proyecto_id, conversacion_id, usuario_integracion_id, autor_tipo, contenido, creado_en)
        VALUES (${proyectoId}, ${id}, ${usuarioId}, 'aplicacion', ${contenido}, NOW())
      `;
      const rows = await tx.$queryRaw<Array<{ id: bigint; creado_en: Date }>>`SELECT id, creado_en FROM integraciones_mensajes WHERE id = LAST_INSERT_ID() LIMIT 1`;
      await tx.$executeRaw`UPDATE integraciones_conversaciones SET actualizado_en = NOW() WHERE id = ${id} AND proyecto_id = ${proyectoId}`;
      return rows[0];
    });
    return { id: mensaje.id.toString(), autor: 'aplicacion', contenido, creadoEn: mensaje.creado_en };
  }


  async listarConversacionesSoporte(claims: IntegracionClaims, estado = 'abierta', limiteString = '50') {
    this.exigirPermiso(claims, 'chat:reply');
    const estadoValido = estado || 'abierta';
    if (!['abierta', 'cerrada', 'todas'].includes(estadoValido)) {
      throw new BadRequestException('El filtro de estado debe ser abierta, cerrada o todas.');
    }
    const limiteNumero = Number(limiteString || 50);
    const limite = Number.isInteger(limiteNumero) ? Math.min(100, Math.max(1, limiteNumero)) : 50;
    const proyectoId = BigInt(claims.projectId);
    const items = estadoValido === 'todas'
      ? await this.prisma.$queryRaw<Array<{
          id: bigint; asunto: string | null; estado: string; creado_en: Date; actualizado_en: Date;
          usuario_externo_id: string; nombre: string; correo: string | null;
          total_mensajes: bigint; ultimo_mensaje: string | null; ultimo_mensaje_en: Date | null;
        }>>`
          SELECT c.id, c.asunto, c.estado, c.creado_en, c.actualizado_en,
            u.usuario_externo_id, u.nombre, u.correo,
            (SELECT COUNT(*) FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id) AS total_mensajes,
            (SELECT m.contenido FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id
              ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje,
            (SELECT m.creado_en FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id
              ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje_en
          FROM integraciones_conversaciones c
          INNER JOIN integraciones_usuarios u
            ON u.id = c.usuario_integracion_id AND u.proyecto_id = c.proyecto_id
          WHERE c.proyecto_id = ${proyectoId} AND c.tipo = 'soporte'
          ORDER BY c.actualizado_en DESC, c.id DESC
          LIMIT ${limite}
        `
      : await this.prisma.$queryRaw<Array<{
          id: bigint; asunto: string | null; estado: string; creado_en: Date; actualizado_en: Date;
          usuario_externo_id: string; nombre: string; correo: string | null;
          total_mensajes: bigint; ultimo_mensaje: string | null; ultimo_mensaje_en: Date | null;
        }>>`
          SELECT c.id, c.asunto, c.estado, c.creado_en, c.actualizado_en,
            u.usuario_externo_id, u.nombre, u.correo,
            (SELECT COUNT(*) FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id) AS total_mensajes,
            (SELECT m.contenido FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id
              ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje,
            (SELECT m.creado_en FROM integraciones_mensajes m
              WHERE m.proyecto_id = c.proyecto_id AND m.conversacion_id = c.id
              ORDER BY m.id DESC LIMIT 1) AS ultimo_mensaje_en
          FROM integraciones_conversaciones c
          INNER JOIN integraciones_usuarios u
            ON u.id = c.usuario_integracion_id AND u.proyecto_id = c.proyecto_id
          WHERE c.proyecto_id = ${proyectoId} AND c.tipo = 'soporte' AND c.estado = ${estadoValido}
          ORDER BY c.actualizado_en DESC, c.id DESC
          LIMIT ${limite}
        `;
    return items.map((item) => ({
      id: item.id.toString(), asunto: item.asunto, estado: item.estado,
      creadoEn: item.creado_en, actualizadoEn: item.actualizado_en,
      usuario: { usuarioExternoId: item.usuario_externo_id, nombre: item.nombre, correo: item.correo },
      totalMensajes: Number(item.total_mensajes), ultimoMensaje: item.ultimo_mensaje,
      ultimoMensajeEn: item.ultimo_mensaje_en,
    }));
  }

  async listarMensajesSoporte(claims: IntegracionClaims, conversacionId: string) {
    this.exigirPermiso(claims, 'chat:reply');
    const id = this.idValido(conversacionId);
    const proyectoId = BigInt(claims.projectId);
    const conversaciones = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM integraciones_conversaciones
      WHERE id = ${id} AND proyecto_id = ${proyectoId} AND tipo = 'soporte' LIMIT 1
    `;
    if (!conversaciones.length) throw new NotFoundException('La conversación de soporte no existe en este proyecto.');
    const mensajes = await this.prisma.$queryRaw<Array<{ id: bigint; autor_tipo: string; contenido: string; creado_en: Date }>>`
      SELECT id, autor_tipo, contenido, creado_en FROM integraciones_mensajes
      WHERE proyecto_id = ${proyectoId} AND conversacion_id = ${id}
      ORDER BY id ASC LIMIT 500
    `;
    return mensajes.map((item) => ({
      id: item.id.toString(), autor: item.autor_tipo,
      contenido: item.contenido, creadoEn: item.creado_en,
    }));
  }

  async actualizarEstadoSoporte(claims: IntegracionClaims, conversacionId: string, estado: 'abierta' | 'cerrada') {
    this.exigirPermiso(claims, 'chat:reply');
    const id = this.idValido(conversacionId);
    const proyectoId = BigInt(claims.projectId);
    const existente = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM integraciones_conversaciones
      WHERE id = ${id} AND proyecto_id = ${proyectoId} AND tipo = 'soporte' LIMIT 1
    `;
    if (!existente.length) throw new NotFoundException('La conversación de soporte no existe en este proyecto.');
    await this.prisma.$executeRaw`
      UPDATE integraciones_conversaciones
      SET estado = ${estado}, actualizado_en = NOW()
      WHERE id = ${id} AND proyecto_id = ${proyectoId}
    `;
    return { id: id.toString(), estado };
  }

  private idValido(valor: string): bigint {
    if (!/^[1-9]\d*$/.test(valor)) throw new BadRequestException('El identificador no es válido.');
    return BigInt(valor);
  }

  private serializarUsuario(usuario: IntegracionUsuarioRow) {
    return { id: usuario.id.toString(), usuarioExternoId: usuario.usuario_externo_id, nombre: usuario.nombre, correo: usuario.correo, fotoUrl: usuario.foto_url, creadoEn: usuario.creado_en };
  }
}
