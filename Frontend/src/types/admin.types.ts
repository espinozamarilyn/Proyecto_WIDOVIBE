export type EstadoCuentaAdmin = 'activo' | 'suspendido' | 'bloqueado';
export type EstadoReporteAdmin = 'pendiente' | 'en_revision' | 'resuelto';
export type PeriodoAdmin = '7d' | '30d' | '90d';

export interface UsuarioAdmin {
  id: string;
  nombre_completo: string;
  nombre_usuario: string;
  correo: string;
  foto_perfil: string | null;
  estado: EstadoCuentaAdmin;
  suspendido_hasta: string | null;
  rol: string;
  creado_en: string | null;
  ultimo_acceso: string | null;
}

export interface PaginaUsuariosAdmin {
  pagina: number;
  limite: number;
  total: number;
  paginas: number;
  usuarios: UsuarioAdmin[];
}

export interface MensajeReporteAdmin {
  id: string;
  contenido: string | null;
  tipo: string;
  creadoEn: string | null;
  eliminado: boolean;
  remitente: { id: string; nombreCompleto: string; nombreUsuario: string } | null;
  conversacion: { id: string; nombre: string | null; tipo: string } | null;
  canal: { id: string; nombre: string; comunidad: { id: string; nombre: string } } | null;
}

export interface ReporteAdmin {
  id: string;
  motivo: string;
  descripcion: string | null;
  estado: EstadoReporteAdmin;
  resolucion: string | null;
  creadoEn: string | null;
  resueltoEn: string | null;
  revisadoPor: string | null;
  reportante: { id: string; nombreCompleto: string; nombreUsuario: string; correo: string } | null;
  usuarioReportado: { id: string; nombreCompleto: string; nombreUsuario: string; estado: string } | null;
  mensajeReportado: MensajeReporteAdmin | null;
}

export interface PaginaReportesAdmin {
  pagina: number;
  limite: number;
  total: number;
  paginas: number;
  reportes: ReporteAdmin[];
}

export interface LimitesOperativosAdmin {
  tamanoMaximoArchivoMb: number;
  maximoCaracteresMensaje: number;
  mensajesPorMinuto: number;
  reunionesActivasPorUsuario: number;
  actualizadoEn: string;
}

export interface ProyectoIntegradoAdmin {
  id: string;
  identificador: string;
  nombre: string;
  descripcion: string | null;
  urlBaseApi: string;
  urlWebsocket: string;
  origenPermitido: string;
  adaptadorPersistencia: 'interno' | 'externo';
  clientId: string;
  permisos: string[];
  estado: 'activo' | 'inactivo';
  estadoConfiguracion: 'correcta' | 'error';
  erroresConfiguracion: string[];
  ultimaValidacionOk: boolean;
  ultimoChequeo: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

export interface CredencialesProyectoAdmin {
  clientId: string;
  clientSecret: string;
  advertencia: string;
}

export interface ActividadAdmin {
  id: string;
  categoria: string;
  nivel: string;
  origen: string;
  codigo: string;
  detalle: string | null;
  entidad: string | null;
  entidadId: string | null;
  actor: { id: string; nombre: string; usuario: string } | null;
  creadoEn: string;
}

export interface SerieDashboardAdmin {
  fecha: string;
  mensajes: number;
  conexiones: number;
  errores: number;
}

export interface DashboardAdmin {
  periodo: PeriodoAdmin;
  desde: string;
  hasta: string;
  resumen: {
    usuariosTotales: number;
    usuariosActivos: number;
    usuariosSuspendidos: number;
    usuariosBloqueados: number;
    usuariosNuevos: number;
    mensajesPeriodo: number;
    comunidadesTotales: number;
    comunidadesNuevas: number;
    reunionesActivas: number;
    reunionesPeriodo: number;
    reportesPendientes: number;
    reportesEnRevision: number;
    reportesResueltos: number;
    proyectosActivos: number;
    proyectosTotales: number;
    conexionesPeriodo: number;
    conexionesActivas: number;
    usuariosConectados: number;
    erroresPeriodo: number;
  };
  serie: SerieDashboardAdmin[];
  notaPrivacidad: string;
}

export interface CrearProyectoAdminRequest {
  nombre: string;
  descripcion?: string;
  urlBaseApi: string;
  urlWebsocket: string;
  origenPermitido: string;
  adaptadorPersistencia: 'interno' | 'externo';
  permisos?: string[];
}

export interface ActualizarProyectoAdminRequest extends Partial<CrearProyectoAdminRequest> {}
