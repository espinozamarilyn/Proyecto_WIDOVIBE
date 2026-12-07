import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ConfiguracionSistemaService } from './configuracion-sistema.service';
import { SocketSessionRegistry } from './socket-session-registry.service';
import { EventosSistemaService } from './eventos-sistema.service';
import { ActualizarEstadoUsuarioDto } from './dto/actualizar-estado-usuario.dto';
import { ActualizarReporteAdminDto } from './dto/actualizar-reporte-admin.dto';
import { ActualizarLimitesDto } from './dto/actualizar-limites.dto';
import { ListarUsuariosAdminDto } from './dto/listar-usuarios-admin.dto';
import { ListarReportesAdminDto } from './dto/listar-reportes-admin.dto';
import { CrearProyectoIntegradoDto } from './dto/crear-proyecto-integrado.dto';
import { ActualizarProyectoIntegradoDto } from './dto/actualizar-proyecto-integrado.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configuracionSistema: ConfiguracionSistemaService,
    private readonly sockets: SocketSessionRegistry,
    private readonly eventos: EventosSistemaService,
  ) {}

  private convertirId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException('El identificador no es válido.');
    }
    return BigInt(id);
  }

  private async registrarAuditoria(
    administradorId: bigint,
    accion: string,
    entidad: string,
    entidadId?: string | null,
    detalle?: string | null,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await tx.registros_administrativos.create({
      data: {
        administrador_id: administradorId,
        accion: accion.slice(0, 80),
        entidad: entidad.slice(0, 80),
        entidad_id: entidadId?.slice(0, 100) ?? null,
        detalle: detalle?.replace(/[\r\n\t]+/g, ' ').slice(0, 500) ?? null,
      },
    });
  }

  private async reactivarSuspensionesVencidas(): Promise<void> {
    const ahora = new Date();
    const resultado = await this.prisma.usuarios.updateMany({
      where: { estado: 'suspendido', suspendido_hasta: { lte: ahora } },
      data: { estado: 'activo', suspendido_hasta: null },
    });
    if (resultado.count === 0) return;

    // Se registra un evento agregado para evitar generar miles de escrituras
    // cuando vencen muchas suspensiones al mismo tiempo.
    await this.eventos.registrar({
      categoria: 'uso',
      nivel: 'info',
      origen: 'administracion',
      codigo: 'suspensiones_expiradas',
      detalle: `${resultado.count} cuenta(s) fueron reactivadas al vencer su suspensión temporal.`,
    });
  }

  async obtenerDashboard(periodoString = '30d') {
    await this.reactivarSuspensionesVencidas();
    const periodos: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };
    const periodoValido = Object.prototype.hasOwnProperty.call(periodos, periodoString);
    const dias = periodoValido ? periodos[periodoString] : 30;
    const desde = new Date();
    desde.setDate(desde.getDate() - (dias - 1));
    desde.setHours(0, 0, 0, 0);

    const [
      usuariosTotales,
      usuariosActivos,
      usuariosSuspendidos,
      usuariosBloqueados,
      usuariosNuevos,
      mensajesPeriodo,
      comunidadesTotales,
      comunidadesNuevas,
      reunionesActivas,
      reunionesPeriodo,
      reportesPendientes,
      reportesEnRevision,
      reportesResueltos,
      proyectosActivos,
      proyectosTotales,
      conexionesPeriodo,
      erroresPeriodo,
      mensajesDiarios,
      eventosDiarios,
    ] = await Promise.all([
      this.prisma.usuarios.count(),
      this.prisma.usuarios.count({ where: { estado: 'activo' } }),
      this.prisma.usuarios.count({ where: { estado: 'suspendido' } }),
      this.prisma.usuarios.count({ where: { estado: 'bloqueado' } }),
      this.prisma.usuarios.count({ where: { creado_en: { gte: desde } } }),
      this.prisma.mensajes.count({ where: { creado_en: { gte: desde }, eliminado_en: null } }),
      this.prisma.comunidades.count(),
      this.prisma.comunidades.count({ where: { creado_en: { gte: desde } } }),
      this.prisma.reuniones.count({ where: { estado: 'activa' } }),
      this.prisma.reuniones.count({ where: { creado_en: { gte: desde } } }),
      this.prisma.reportes.count({ where: { estado: 'pendiente' } }),
      this.prisma.reportes.count({ where: { estado: 'en_revision' } }),
      this.prisma.reportes.count({ where: { estado: 'resuelto' } }),
      this.prisma.proyectos_integrados.count({ where: { estado: 'activo' } }),
      this.prisma.proyectos_integrados.count(),
      this.prisma.eventos_sistema.count({
        where: { categoria: 'conexion', codigo: 'socket_conectado', creado_en: { gte: desde } },
      }),
      this.prisma.eventos_sistema.count({ where: { categoria: 'error', creado_en: { gte: desde } } }),
      this.prisma.$queryRaw<Array<{ dia: string; total: bigint }>>`
        SELECT DATE_FORMAT(creado_en, '%Y-%m-%d') AS dia, COUNT(*) AS total
        FROM mensajes
        WHERE creado_en >= ${desde} AND eliminado_en IS NULL
        GROUP BY DATE(creado_en)
        ORDER BY DATE(creado_en) ASC
      `,
      this.prisma.$queryRaw<Array<{ dia: string; categoria: string; total: bigint }>>`
        SELECT DATE_FORMAT(creado_en, '%Y-%m-%d') AS dia, categoria, COUNT(*) AS total
        FROM eventos_sistema
        WHERE creado_en >= ${desde} AND ((categoria = 'conexion' AND codigo = 'socket_conectado') OR categoria = 'error')
        GROUP BY DATE(creado_en), categoria
        ORDER BY DATE(creado_en) ASC
      `,
    ]);

    const diasGrafica: Array<{ fecha: string; mensajes: number; conexiones: number; errores: number }> = [];
    const porFecha = new Map<string, { mensajes: number; conexiones: number; errores: number }>();
    for (let index = 0; index < dias; index += 1) {
      const fecha = new Date(desde);
      fecha.setDate(desde.getDate() + index);
      const clave = fecha.toISOString().slice(0, 10);
      porFecha.set(clave, { mensajes: 0, conexiones: 0, errores: 0 });
    }
    for (const item of mensajesDiarios) {
      const registro = porFecha.get(String(item.dia));
      if (registro) registro.mensajes = Number(item.total);
    }
    for (const item of eventosDiarios) {
      const registro = porFecha.get(String(item.dia));
      if (!registro) continue;
      if (item.categoria === 'conexion') registro.conexiones = Number(item.total);
      if (item.categoria === 'error') registro.errores = Number(item.total);
    }
    for (const [fecha, valores] of porFecha) diasGrafica.push({ fecha, ...valores });

    return {
      periodo: periodoValido ? periodoString : '30d',
      desde,
      hasta: new Date(),
      resumen: {
        usuariosTotales,
        usuariosActivos,
        usuariosSuspendidos,
        usuariosBloqueados,
        usuariosNuevos,
        mensajesPeriodo,
        comunidadesTotales,
        comunidadesNuevas,
        reunionesActivas,
        reunionesPeriodo,
        reportesPendientes,
        reportesEnRevision,
        reportesResueltos,
        proyectosActivos,
        proyectosTotales,
        conexionesPeriodo,
        conexionesActivas: this.sockets.contarConexiones(),
        usuariosConectados: this.sockets.contarUsuariosConectados(),
        erroresPeriodo,
      },
      serie: diasGrafica,
      notaPrivacidad: 'Las métricas son agregadas. El panel no consulta ni presenta el contenido general de conversaciones.',
    };
  }

  async listarUsuarios(query: ListarUsuariosAdminDto) {
    await this.reactivarSuspensionesVencidas();
    const pagina = Math.max(1, query.pagina || 1);
    const limite = Math.min(100, Math.max(5, query.limite || 20));
    const busqueda = query.busqueda?.trim();
    const where: Prisma.usuariosWhereInput = {};
    if (query.estado) where.estado = query.estado;
    if (busqueda) {
      const coincidencias: Prisma.usuariosWhereInput[] = [
        { nombre_completo: { contains: busqueda } },
        { nombre_usuario: { contains: busqueda } },
        { correo: { contains: busqueda } },
      ];
      if (/^[1-9]\d*$/.test(busqueda)) {
        try { coincidencias.push({ id: BigInt(busqueda) }); } catch { /* el resto de criterios sigue aplicando */ }
      }
      where.OR = coincidencias;
    }

    const [total, usuarios] = await Promise.all([
      this.prisma.usuarios.count({ where }),
      this.prisma.usuarios.findMany({
        where,
        orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
        select: {
          id: true,
          nombre_completo: true,
          nombre_usuario: true,
          correo: true,
          foto_perfil: true,
          estado: true,
          suspendido_hasta: true,
          rol: true,
          creado_en: true,
          ultimo_acceso: true,
        },
      }),
    ]);

    return {
      pagina,
      limite,
      total,
      paginas: Math.max(1, Math.ceil(total / limite)),
      usuarios: usuarios.map((usuario) => ({ ...usuario, id: usuario.id.toString() })),
    };
  }

  async actualizarEstadoUsuario(administradorIdString: string, usuarioIdString: string, datos: ActualizarEstadoUsuarioDto) {
    const administradorId = this.convertirId(administradorIdString);
    const usuarioId = this.convertirId(usuarioIdString);
    const motivo = datos.motivo.trim();
    if (motivo.length < 5) {
      throw new BadRequestException('El motivo debe contener al menos 5 caracteres útiles.');
    }
    if (administradorId === usuarioId) {
      throw new BadRequestException('No puedes cambiar el estado de tu propia cuenta desde el panel.');
    }

    const objetivo = await this.prisma.usuarios.findUnique({
      where: { id: usuarioId },
      select: { id: true, nombre_completo: true, nombre_usuario: true, estado: true, rol: true },
    });
    if (!objetivo) throw new NotFoundException('La cuenta no existe.');
    if (objetivo.rol === 'administrador') {
      throw new BadRequestException('Por seguridad, este panel no permite suspender o bloquear otras cuentas administradoras.');
    }
    if (objetivo.estado === datos.estado) {
      throw new ConflictException('La cuenta ya tiene ese estado.');
    }

    const suspendidoHasta = datos.estado === 'suspendido'
      ? new Date(Date.now() + (datos.duracionDias || 7) * 24 * 60 * 60 * 1000)
      : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.usuarios.update({
        where: { id: usuarioId },
        data: { estado: datos.estado, suspendido_hasta: suspendidoHasta },
      });
      await tx.registros_administrativos.create({
        data: {
          administrador_id: administradorId,
          accion: `cuenta_${datos.estado}`,
          entidad: 'usuario',
          entidad_id: usuarioId.toString(),
          detalle: `${datos.estado === 'suspendido' ? `Suspensión hasta ${suspendidoHasta?.toISOString()}. ` : ''}Estado ${objetivo.estado} → ${datos.estado}. Motivo: ${motivo}`.slice(0, 500),
        },
      });

      const preferencias = await tx.configuracion_usuario.findUnique({
        where: { usuario_id: usuarioId },
        select: { notificaciones_activadas: true },
      });
      if (preferencias?.notificaciones_activadas !== false) {
        await tx.notificaciones.create({
          data: {
            usuario_id: usuarioId,
            tipo: 'sistema',
            titulo: 'Actualización del estado de tu cuenta',
            contenido: datos.estado === 'activo'
              ? 'Tu cuenta fue reactivada por el equipo de administración.'
              : datos.estado === 'suspendido'
                ? 'Tu cuenta fue suspendida temporalmente. Contacta con soporte si necesitas más información.'
                : 'Tu cuenta fue bloqueada por el equipo de administración.',
            leida: false,
          },
        });
      }
    });

    if (datos.estado !== 'activo') this.sockets.desconectarUsuario(usuarioId.toString());

    return {
      mensaje: 'El estado de la cuenta se actualizó correctamente.',
      usuario: {
        id: objetivo.id.toString(),
        nombreCompleto: objetivo.nombre_completo,
        nombreUsuario: objetivo.nombre_usuario,
        estadoAnterior: objetivo.estado,
        estado: datos.estado,
        suspendidoHasta,
      },
    };
  }

  async listarReportes(query: ListarReportesAdminDto) {
    const pagina = Math.max(1, query.pagina || 1);
    const limite = Math.min(50, Math.max(5, query.limite || 20));
    const where = query.estado ? { estado: query.estado } : {};
    const [total, reportes] = await Promise.all([
      this.prisma.reportes.count({ where }),
      this.prisma.reportes.findMany({
        where,
        orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
        include: {
          usuarios_reportes_reportante_idTousuarios: {
            select: { id: true, nombre_completo: true, nombre_usuario: true, correo: true },
          },
          usuarios_reportes_usuario_reportado_idTousuarios: {
            select: { id: true, nombre_completo: true, nombre_usuario: true, correo: true, estado: true },
          },
          mensajes: {
            select: {
              id: true,
              contenido: true,
              tipo: true,
              creado_en: true,
              eliminado_en: true,
              usuarios: { select: { id: true, nombre_completo: true, nombre_usuario: true } },
              conversaciones: { select: { id: true, nombre: true, tipo: true } },
              canales_comunidad: {
                select: { id: true, nombre: true, comunidades: { select: { id: true, nombre: true } } },
              },
            },
          },
        },
      }),
    ]);

    const serializados = reportes.map((reporte) => ({
      id: reporte.id.toString(),
      motivo: reporte.motivo,
      descripcion: reporte.descripcion,
      estado: reporte.estado,
      resolucion: reporte.resolucion,
      creadoEn: reporte.creado_en,
      resueltoEn: reporte.resuelto_en,
      revisadoPor: reporte.revisado_por?.toString() ?? null,
      reportante: reporte.usuarios_reportes_reportante_idTousuarios
        ? {
            id: reporte.usuarios_reportes_reportante_idTousuarios.id.toString(),
            nombreCompleto: reporte.usuarios_reportes_reportante_idTousuarios.nombre_completo,
            nombreUsuario: reporte.usuarios_reportes_reportante_idTousuarios.nombre_usuario,
            correo: reporte.usuarios_reportes_reportante_idTousuarios.correo,
          }
        : null,
      usuarioReportado: reporte.usuarios_reportes_usuario_reportado_idTousuarios
        ? {
            id: reporte.usuarios_reportes_usuario_reportado_idTousuarios.id.toString(),
            nombreCompleto: reporte.usuarios_reportes_usuario_reportado_idTousuarios.nombre_completo,
            nombreUsuario: reporte.usuarios_reportes_usuario_reportado_idTousuarios.nombre_usuario,
            estado: reporte.usuarios_reportes_usuario_reportado_idTousuarios.estado,
          }
        : null,
      mensajeReportado: reporte.mensajes
        ? {
            id: reporte.mensajes.id.toString(),
            contenido: reporte.mensajes.contenido,
            tipo: reporte.mensajes.tipo,
            creadoEn: reporte.mensajes.creado_en,
            eliminado: reporte.mensajes.eliminado_en !== null,
            remitente: reporte.mensajes.usuarios
              ? {
                  id: reporte.mensajes.usuarios.id.toString(),
                  nombreCompleto: reporte.mensajes.usuarios.nombre_completo,
                  nombreUsuario: reporte.mensajes.usuarios.nombre_usuario,
                }
              : null,
            conversacion: reporte.mensajes.conversaciones
              ? {
                  id: reporte.mensajes.conversaciones.id.toString(),
                  nombre: reporte.mensajes.conversaciones.nombre,
                  tipo: reporte.mensajes.conversaciones.tipo,
                }
              : null,
            canal: reporte.mensajes.canales_comunidad
              ? {
                  id: reporte.mensajes.canales_comunidad.id.toString(),
                  nombre: reporte.mensajes.canales_comunidad.nombre,
                  comunidad: {
                    id: reporte.mensajes.canales_comunidad.comunidades.id.toString(),
                    nombre: reporte.mensajes.canales_comunidad.comunidades.nombre,
                  },
                }
              : null,
          }
        : null,
    }));

    return {
      pagina,
      limite,
      total,
      paginas: Math.max(1, Math.ceil(total / limite)),
      reportes: serializados,
    };
  }

  async actualizarReporte(administradorIdString: string, reporteIdString: string, datos: ActualizarReporteAdminDto) {
    const administradorId = this.convertirId(administradorIdString);
    const reporteId = this.convertirId(reporteIdString);
    const reporte = await this.prisma.reportes.findUnique({ where: { id: reporteId } });
    if (!reporte) throw new NotFoundException('El reporte no existe.');
    const resolucion = datos.resolucion?.trim() || null;
    if (datos.estado === 'resuelto' && (!resolucion || resolucion.length < 5)) {
      throw new BadRequestException('La resolución debe contener al menos 5 caracteres útiles.');
    }

    const actualizado = await this.prisma.$transaction(async (tx) => {
      const resultado = await tx.reportes.update({
        where: { id: reporteId },
        data: {
          estado: datos.estado,
          // Si un reporte resuelto vuelve a revisión, se conserva la resolución anterior como antecedente.
          resolucion: datos.estado === 'resuelto' ? resolucion : reporte.resolucion,
          revisado_por: datos.estado === 'pendiente' ? null : administradorId,
          resuelto_en: datos.estado === 'resuelto' ? new Date() : null,
        },
      });
      await tx.registros_administrativos.create({
        data: {
          administrador_id: administradorId,
          accion: `reporte_${datos.estado}`,
          entidad: 'reporte',
          entidad_id: reporteId.toString(),
          detalle: `Estado actualizado a ${datos.estado}${resolucion ? '. Resolución registrada.' : '.'}`,
        },
      });
      const preferencias = await tx.configuracion_usuario.findUnique({
        where: { usuario_id: reporte.reportante_id },
        select: { notificaciones_activadas: true },
      });
      if (preferencias?.notificaciones_activadas !== false) {
        await tx.notificaciones.create({
          data: {
            usuario_id: reporte.reportante_id,
            tipo: 'sistema',
            titulo: 'Actualización de tu reporte',
            contenido: datos.estado === 'resuelto'
              ? 'Tu reporte fue revisado y se registró una resolución.'
              : datos.estado === 'en_revision'
                ? 'Tu reporte comenzó a ser revisado por el equipo.'
                : 'El reporte volvió a la lista de pendientes.',
            referencia_id: reporteId,
            leida: false,
          },
        });
      }
      return resultado;
    });

    return {
      id: actualizado.id.toString(),
      estado: actualizado.estado,
      resolucion: actualizado.resolucion,
      revisadoPor: actualizado.revisado_por?.toString() ?? null,
      resueltoEn: actualizado.resuelto_en,
    };
  }

  async obtenerLimites() {
    return this.configuracionSistema.obtener();
  }

  async actualizarLimites(administradorIdString: string, datos: ActualizarLimitesDto) {
    const administradorId = this.convertirId(administradorIdString);
    const actualizado = await this.prisma.$transaction(async (tx) => {
      const configuracion = await tx.configuracion_sistema.upsert({
        where: { id: 1 },
        create: {
          id: 1,
          tamano_maximo_archivo_mb: datos.tamanoMaximoArchivoMb,
          maximo_caracteres_mensaje: datos.maximoCaracteresMensaje,
          mensajes_por_minuto: datos.mensajesPorMinuto,
          reuniones_activas_por_usuario: datos.reunionesActivasPorUsuario,
          actualizado_por: administradorId,
        },
        update: {
          tamano_maximo_archivo_mb: datos.tamanoMaximoArchivoMb,
          maximo_caracteres_mensaje: datos.maximoCaracteresMensaje,
          mensajes_por_minuto: datos.mensajesPorMinuto,
          reuniones_activas_por_usuario: datos.reunionesActivasPorUsuario,
          actualizado_por: administradorId,
        },
      });
      await this.registrarAuditoria(
        administradorId,
        'limites_actualizados',
        'configuracion_sistema',
        '1',
        `Archivo ${datos.tamanoMaximoArchivoMb} MB; mensaje ${datos.maximoCaracteresMensaje} caracteres; ${datos.mensajesPorMinuto} mensajes/min; ${datos.reunionesActivasPorUsuario} reuniones activas por usuario.`,
        tx,
      );
      return configuracion;
    });
    return {
      tamanoMaximoArchivoMb: actualizado.tamano_maximo_archivo_mb,
      maximoCaracteresMensaje: actualizado.maximo_caracteres_mensaje,
      mensajesPorMinuto: actualizado.mensajes_por_minuto,
      reunionesActivasPorUsuario: actualizado.reuniones_activas_por_usuario,
      actualizadoEn: actualizado.actualizado_en,
    };
  }

  private normalizarOrigen(valor: string): string {
    const entradas = valor.split(',').map((item) => item.trim()).filter(Boolean);
    if (!entradas.length) return valor.trim();
    try {
      const origenes = entradas.map((item) => new URL(item).origin);
      return [...new Set(origenes)].join(',');
    } catch {
      return valor.trim();
    }
  }

  private validarConfiguracionProyecto(datos: {
    urlBaseApi: string;
    urlWebsocket: string;
    origenPermitido: string;
  }): string[] {
    const errores: string[] = [];
    const validaUrl = (valor: string, protocolos: string[], permitirHttpLocal: boolean): URL | null => {
      try {
        const url = new URL(valor);
        if (!protocolos.includes(url.protocol)) return null;
        const esLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
        if (url.protocol === 'http:' && (!permitirHttpLocal || !esLocal)) return null;
        if (url.protocol === 'ws:' && !esLocal) return null;
        if (url.username || url.password || url.search || url.hash) return null;
        return url;
      } catch {
        return null;
      }
    };

    if (!validaUrl(datos.urlBaseApi, ['https:', 'http:'], true)) {
      errores.push('La URL base de API debe usar HTTPS; HTTP solo se admite en localhost.');
    }
    if (!validaUrl(datos.urlWebsocket, ['wss:', 'ws:'], true)) {
      errores.push('La URL WebSocket debe usar WSS; WS solo se admite en localhost.');
    }
    const origenes = datos.origenPermitido.split(',').map((item) => item.trim()).filter(Boolean);
    if (!origenes.length || origenes.length > 5) {
      errores.push('Debes indicar entre uno y cinco orígenes permitidos.');
    } else {
      for (const valor of origenes) {
        const origen = validaUrl(valor, ['https:', 'http:'], true);
        if (!origen || (origen.pathname !== '/' && origen.pathname !== '')) {
          errores.push(`El origen permitido no es válido: ${valor}. Usa HTTPS/localhost y no incluyas rutas.`);
        }
      }
    }
    return errores;
  }

  private validarPermisosIntegracion(permisos: string[]): void {
    if (!permisos.includes('session:create')) {
      throw new BadRequestException('Toda integración debe conservar el permiso session:create para autenticar usuarios externos.');
    }
    const dependencias: Array<[string, string]> = [
      ['chat:write', 'chat:read'],
      ['community:write', 'community:read'],
      ['meet:write', 'meet:read'],
    ];
    for (const [necesario, requerido] of dependencias) {
      if (permisos.includes(necesario) && !permisos.includes(requerido)) {
        throw new BadRequestException(`El permiso ${necesario} requiere también ${requerido}.`);
      }
    }
  }

  private serializarProyecto(proyecto: any, permisos: string[] = []) {
    const errores = this.validarConfiguracionProyecto({
      urlBaseApi: proyecto.url_base_api,
      urlWebsocket: proyecto.url_websocket,
      origenPermitido: proyecto.origen_permitido,
    });
    return {
      id: proyecto.id.toString(),
      identificador: proyecto.identificador,
      nombre: proyecto.nombre,
      descripcion: proyecto.descripcion,
      urlBaseApi: proyecto.url_base_api,
      urlWebsocket: proyecto.url_websocket,
      origenPermitido: proyecto.origen_permitido,
      adaptadorPersistencia: proyecto.adaptador_persistencia,
      clientId: proyecto.client_id,
      permisos,
      estado: proyecto.estado,
      estadoConfiguracion: errores.length ? 'error' : 'correcta',
      erroresConfiguracion: errores,
      ultimaValidacionOk: errores.length === 0,
      ultimoChequeo: proyecto.ultimo_chequeo,
      creadoEn: proyecto.creado_en,
      actualizadoEn: proyecto.actualizado_en,
    };
  }

  async listarProyectos() {
    const proyectos = await this.prisma.proyectos_integrados.findMany({
      orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
    });
    return Promise.all(proyectos.map(async (proyecto) => {
      const filas = await this.prisma.$queryRaw<Array<{ permiso: string }>>`
        SELECT permiso FROM proyectos_integrados_permisos WHERE proyecto_id = ${proyecto.id}
      `;
      return this.serializarProyecto(proyecto, filas.map((fila) => fila.permiso));
    }));
  }

  async crearProyecto(administradorIdString: string, datos: CrearProyectoIntegradoDto) {
    const administradorId = this.convertirId(administradorIdString);
    const nombreProyecto = datos.nombre.trim();
    if (nombreProyecto.length < 2) throw new BadRequestException('El nombre del proyecto debe contener al menos 2 caracteres útiles.');
    const permisosSolicitados = datos.permisos ?? ['session:create', 'chat:read', 'chat:write'];
    this.validarPermisosIntegracion(permisosSolicitados);
    const valores = {
      urlBaseApi: datos.urlBaseApi.trim(),
      urlWebsocket: datos.urlWebsocket.trim(),
      origenPermitido: this.normalizarOrigen(datos.origenPermitido.trim()),
    };
    const errores = this.validarConfiguracionProyecto(valores);
    const secreto = randomBytes(32).toString('base64url');
    const clientId = `wvd_${randomBytes(16).toString('hex')}`;
    const creado = await this.prisma.$transaction(async (tx) => {
      const proyecto = await tx.proyectos_integrados.create({
        data: {
          identificador: randomUUID(),
          nombre: nombreProyecto,
          descripcion: datos.descripcion?.trim() || null,
          url_base_api: valores.urlBaseApi,
          url_websocket: valores.urlWebsocket,
          origen_permitido: valores.origenPermitido,
          adaptador_persistencia: datos.adaptadorPersistencia,
          client_id: clientId,
          secreto_hash: createHash('sha256').update(secreto).digest('hex'),
          estado: errores.length === 0 ? 'activo' : 'inactivo',
          ultima_validacion_ok: errores.length === 0,
          ultimo_error: errores.length ? errores.join(' ') : null,
          ultimo_chequeo: new Date(),
          creado_por: administradorId,
        },
      });
      const permisos = permisosSolicitados;
      for (const permiso of permisos) {
        await tx.$executeRaw`INSERT INTO proyectos_integrados_permisos (proyecto_id, permiso, creado_en) VALUES (${proyecto.id}, ${permiso}, NOW())`;
      }
      await this.registrarAuditoria(administradorId, 'proyecto_creado', 'proyecto_integrado', proyecto.id.toString(), `Proyecto ${proyecto.nombre} registrado.`, tx);
      return { proyecto, permisos };
    });
    return {
      proyecto: this.serializarProyecto(creado.proyecto, creado.permisos),
      credenciales: { clientId, clientSecret: secreto },
      advertencia: 'El secreto solo se muestra ahora. Guárdalo en un gestor seguro; Wydovibe conserva únicamente su hash.',
    };
  }

  async actualizarProyecto(administradorIdString: string, proyectoIdString: string, datos: ActualizarProyectoIntegradoDto) {
    const administradorId = this.convertirId(administradorIdString);
    const proyectoId = this.convertirId(proyectoIdString);
    const anterior = await this.prisma.proyectos_integrados.findUnique({ where: { id: proyectoId } });
    if (!anterior) throw new NotFoundException('El proyecto integrado no existe.');
    if (datos.nombre !== undefined && datos.nombre.trim().length < 2) {
      throw new BadRequestException('El nombre del proyecto debe contener al menos 2 caracteres útiles.');
    }

    const valores = {
      urlBaseApi: datos.urlBaseApi?.trim() ?? anterior.url_base_api,
      urlWebsocket: datos.urlWebsocket?.trim() ?? anterior.url_websocket,
      origenPermitido: this.normalizarOrigen(
        datos.origenPermitido?.trim() ?? anterior.origen_permitido,
      ),
    };
    if (datos.permisos !== undefined) this.validarPermisosIntegracion(datos.permisos);
    const errores = this.validarConfiguracionProyecto(valores);
    const actualizado = await this.prisma.$transaction(async (tx) => {
      const proyecto = await tx.proyectos_integrados.update({
        where: { id: proyectoId },
        data: {
          ...(datos.nombre !== undefined ? { nombre: datos.nombre.trim() } : {}),
          ...(datos.descripcion !== undefined ? { descripcion: datos.descripcion.trim() || null } : {}),
          url_base_api: valores.urlBaseApi,
          url_websocket: valores.urlWebsocket,
          origen_permitido: valores.origenPermitido,
          ...(datos.adaptadorPersistencia !== undefined ? { adaptador_persistencia: datos.adaptadorPersistencia } : {}),
          estado: errores.length ? 'inactivo' : anterior.estado,
          ultima_validacion_ok: errores.length === 0,
          ultimo_error: errores.length ? errores.join(' ') : null,
          ultimo_chequeo: new Date(),
          actualizado_en: new Date(),
        },
      });
      let permisos: string[];
      if (datos.permisos !== undefined) {
        await tx.$executeRaw`DELETE FROM proyectos_integrados_permisos WHERE proyecto_id = ${proyectoId}`;
        for (const permiso of datos.permisos) {
          await tx.$executeRaw`INSERT INTO proyectos_integrados_permisos (proyecto_id, permiso, creado_en) VALUES (${proyectoId}, ${permiso}, NOW())`;
        }
        permisos = datos.permisos;
      } else {
        const filas = await tx.$queryRaw<Array<{ permiso: string }>>`SELECT permiso FROM proyectos_integrados_permisos WHERE proyecto_id = ${proyectoId}`;
        permisos = filas.map((fila) => fila.permiso);
      }
      await this.registrarAuditoria(administradorId, 'proyecto_actualizado', 'proyecto_integrado', proyectoId.toString(), `Configuración del proyecto ${proyecto.nombre} modificada.`, tx);
      return { proyecto, permisos };
    });
    return this.serializarProyecto(actualizado.proyecto, actualizado.permisos);
  }

  async cambiarEstadoProyecto(administradorIdString: string, proyectoIdString: string, activo: boolean) {
    const administradorId = this.convertirId(administradorIdString);
    const proyectoId = this.convertirId(proyectoIdString);
    const proyecto = await this.prisma.proyectos_integrados.findUnique({ where: { id: proyectoId } });
    if (!proyecto) throw new NotFoundException('El proyecto integrado no existe.');
    const errores = this.validarConfiguracionProyecto({
      urlBaseApi: proyecto.url_base_api,
      urlWebsocket: proyecto.url_websocket,
      origenPermitido: proyecto.origen_permitido,
    });
    if (activo && errores.length) {
      throw new BadRequestException('Corrige la configuración del proyecto antes de activarlo.');
    }
    const actualizado = await this.prisma.$transaction(async (tx) => {
      const resultado = await tx.proyectos_integrados.update({
        where: { id: proyectoId },
        data: { estado: activo ? 'activo' : 'inactivo', actualizado_en: new Date() },
      });
      await this.registrarAuditoria(administradorId, activo ? 'proyecto_activado' : 'proyecto_desactivado', 'proyecto_integrado', proyectoId.toString(), `${proyecto.nombre} ${activo ? 'activado' : 'desactivado'}.`, tx);
      return resultado;
    });
    return this.serializarProyecto(actualizado);
  }

  async validarProyecto(administradorIdString: string, proyectoIdString: string) {
    const administradorId = this.convertirId(administradorIdString);
    const proyectoId = this.convertirId(proyectoIdString);
    const proyecto = await this.prisma.proyectos_integrados.findUnique({ where: { id: proyectoId } });
    if (!proyecto) throw new NotFoundException('El proyecto integrado no existe.');
    const errores = this.validarConfiguracionProyecto({
      urlBaseApi: proyecto.url_base_api,
      urlWebsocket: proyecto.url_websocket,
      origenPermitido: proyecto.origen_permitido,
    });
    const actualizado = await this.prisma.$transaction(async (tx) => {
      const resultado = await tx.proyectos_integrados.update({
        where: { id: proyectoId },
        data: {
          ultima_validacion_ok: errores.length === 0,
          ultimo_error: errores.length ? errores.join(' ') : null,
          ultimo_chequeo: new Date(),
        },
      });
      await this.registrarAuditoria(administradorId, 'proyecto_validado', 'proyecto_integrado', proyectoId.toString(), errores.length ? `Validación con observaciones: ${errores.join(' ')}` : `Configuración del proyecto ${proyecto.nombre} válida.`, tx);
      return resultado;
    });
    return this.serializarProyecto(actualizado);
  }

  async rotarSecretoProyecto(administradorIdString: string, proyectoIdString: string) {
    const administradorId = this.convertirId(administradorIdString);
    const proyectoId = this.convertirId(proyectoIdString);
    const proyecto = await this.prisma.proyectos_integrados.findUnique({ where: { id: proyectoId } });
    if (!proyecto) throw new NotFoundException('El proyecto integrado no existe.');
    const secreto = randomBytes(32).toString('base64url');
    await this.prisma.$transaction(async (tx) => {
      await tx.proyectos_integrados.update({
        where: { id: proyectoId },
        data: { secreto_hash: createHash('sha256').update(secreto).digest('hex'), actualizado_en: new Date() },
      });
      await this.registrarAuditoria(administradorId, 'secreto_proyecto_rotado', 'proyecto_integrado', proyectoId.toString(), `Se rotó el secreto del proyecto ${proyecto.nombre}.`, tx);
    });
    return {
      clientId: proyecto.client_id,
      clientSecret: secreto,
      advertencia: 'El secreto solo se muestra ahora. Actualiza la configuración del proyecto integrado.',
    };
  }

  async listarActividad(limiteString = '80') {
    const limiteNumero = Number(limiteString);
    const limite = Number.isInteger(limiteNumero) ? Math.min(100, Math.max(10, limiteNumero)) : 80;
    const [auditoria, eventos] = await Promise.all([
      this.prisma.registros_administrativos.findMany({
        take: limite,
        orderBy: { creado_en: 'desc' },
        include: { administrador: { select: { id: true, nombre_completo: true, nombre_usuario: true } } },
      }),
      this.prisma.eventos_sistema.findMany({
        take: limite,
        orderBy: { creado_en: 'desc' },
        include: { usuario: { select: { id: true, nombre_completo: true, nombre_usuario: true } } },
      }),
    ]);

    const registros = [
      ...auditoria.map((item) => ({
        id: `admin-${item.id}`,
        categoria: 'administrativo',
        nivel: 'info',
        origen: 'panel',
        codigo: item.accion,
        detalle: item.detalle,
        entidad: item.entidad,
        entidadId: item.entidad_id,
        actor: item.administrador ? {
          id: item.administrador.id.toString(),
          nombre: item.administrador.nombre_completo,
          usuario: item.administrador.nombre_usuario,
        } : null,
        creadoEn: item.creado_en,
      })),
      ...eventos.map((item) => ({
        id: `evento-${item.id}`,
        categoria: item.categoria,
        nivel: item.nivel,
        origen: item.origen,
        codigo: item.codigo,
        detalle: item.detalle,
        entidad: null,
        entidadId: null,
        actor: item.usuario ? {
          id: item.usuario.id.toString(),
          nombre: item.usuario.nombre_completo,
          usuario: item.usuario.nombre_usuario,
        } : null,
        creadoEn: item.creado_en,
      })),
    ];
    return registros.sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime()).slice(0, limite);
  }
}
