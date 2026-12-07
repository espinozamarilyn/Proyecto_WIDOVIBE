import { apiService } from './api.service';
import type {
  ActividadAdmin,
  ActualizarProyectoAdminRequest,
  CredencialesProyectoAdmin,
  CrearProyectoAdminRequest,
  DashboardAdmin,
  EstadoCuentaAdmin,
  EstadoReporteAdmin,
  LimitesOperativosAdmin,
  PaginaUsuariosAdmin,
  PaginaReportesAdmin,
  PeriodoAdmin,
  ProyectoIntegradoAdmin,
  ReporteAdmin,
} from '../../types/admin.types';

class AdminService {
  dashboard(periodo: PeriodoAdmin = '30d'): Promise<DashboardAdmin> {
    return apiService.get(`/admin/dashboard?periodo=${periodo}`);
  }

  usuarios(params: {
    pagina?: number;
    limite?: number;
    busqueda?: string;
    estado?: EstadoCuentaAdmin | '';
  } = {}): Promise<PaginaUsuariosAdmin> {
    const query = new URLSearchParams();
    if (params.pagina) query.set('pagina', String(params.pagina));
    if (params.limite) query.set('limite', String(params.limite));
    if (params.busqueda?.trim()) query.set('busqueda', params.busqueda.trim());
    if (params.estado) query.set('estado', params.estado);
    return apiService.get(`/admin/usuarios?${query.toString()}`);
  }

  actualizarEstadoUsuario(id: string, estado: EstadoCuentaAdmin, motivo: string, duracionDias?: number) {
    return apiService.patch(`/admin/usuarios/${encodeURIComponent(id)}/estado`, { estado, motivo, ...(estado === 'suspendido' ? { duracionDias } : {}) });
  }

  reportes(params: { pagina?: number; limite?: number; estado?: EstadoReporteAdmin | '' } = {}): Promise<PaginaReportesAdmin> {
    const query = new URLSearchParams();
    if (params.pagina) query.set('pagina', String(params.pagina));
    if (params.limite) query.set('limite', String(params.limite));
    if (params.estado) query.set('estado', params.estado);
    return apiService.get(`/admin/reportes?${query.toString()}`);
  }

  actualizarReporte(id: string, estado: EstadoReporteAdmin, resolucion?: string) {
    return apiService.patch(`/admin/reportes/${encodeURIComponent(id)}`, { estado, resolucion });
  }

  limites(): Promise<LimitesOperativosAdmin> {
    return apiService.get('/admin/limites');
  }

  actualizarLimites(datos: LimitesOperativosAdmin) {
    return apiService.patch('/admin/limites', {
      tamanoMaximoArchivoMb: datos.tamanoMaximoArchivoMb,
      maximoCaracteresMensaje: datos.maximoCaracteresMensaje,
      mensajesPorMinuto: datos.mensajesPorMinuto,
      reunionesActivasPorUsuario: datos.reunionesActivasPorUsuario,
    });
  }

  proyectos(): Promise<ProyectoIntegradoAdmin[]> {
    return apiService.get('/admin/proyectos');
  }

  crearProyecto(datos: CrearProyectoAdminRequest): Promise<{
    proyecto: ProyectoIntegradoAdmin;
    credenciales: CredencialesProyectoAdmin;
    advertencia: string;
  }> {
    return apiService.post('/admin/proyectos', datos);
  }

  actualizarProyecto(id: string, datos: ActualizarProyectoAdminRequest): Promise<ProyectoIntegradoAdmin> {
    return apiService.patch(`/admin/proyectos/${encodeURIComponent(id)}`, datos);
  }

  cambiarEstadoProyecto(id: string, activo: boolean): Promise<ProyectoIntegradoAdmin> {
    return apiService.patch(`/admin/proyectos/${encodeURIComponent(id)}/estado`, { activo });
  }

  validarProyecto(id: string): Promise<ProyectoIntegradoAdmin> {
    return apiService.post(`/admin/proyectos/${encodeURIComponent(id)}/validar`);
  }

  rotarSecreto(id: string): Promise<CredencialesProyectoAdmin> {
    return apiService.post(`/admin/proyectos/${encodeURIComponent(id)}/rotar-secreto`);
  }

  actividad(limite = 80): Promise<ActividadAdmin[]> {
    return apiService.get(`/admin/actividad?limite=${limite}`);
  }
}

export const adminService = new AdminService();
