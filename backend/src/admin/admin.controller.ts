import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';
import { ActualizarEstadoUsuarioDto } from './dto/actualizar-estado-usuario.dto';
import { ActualizarReporteAdminDto } from './dto/actualizar-reporte-admin.dto';
import { ActualizarLimitesDto } from './dto/actualizar-limites.dto';
import { ListarUsuariosAdminDto } from './dto/listar-usuarios-admin.dto';
import { ListarReportesAdminDto } from './dto/listar-reportes-admin.dto';
import { CrearProyectoIntegradoDto } from './dto/crear-proyecto-integrado.dto';
import { ActualizarProyectoIntegradoDto } from './dto/actualizar-proyecto-integrado.dto';
import { CambiarEstadoProyectoDto } from './dto/cambiar-estado-proyecto.dto';

interface RequestAdmin extends Request {
  user: { id: string };
}

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('dashboard')
  dashboard(@Query('periodo') periodo?: string) {
    return this.adminService.obtenerDashboard(periodo);
  }

  @Get('usuarios')
  usuarios(@Query() query: ListarUsuariosAdminDto) {
    return this.adminService.listarUsuarios(query);
  }

  @Patch('usuarios/:id/estado')
  cambiarEstadoUsuario(
    @Req() req: RequestAdmin,
    @Param('id') id: string,
    @Body() datos: ActualizarEstadoUsuarioDto,
  ) {
    return this.adminService.actualizarEstadoUsuario(req.user.id, id, datos);
  }

  @Get('reportes')
  reportes(@Query() query: ListarReportesAdminDto) {
    return this.adminService.listarReportes(query);
  }

  @Patch('reportes/:id')
  actualizarReporte(
    @Req() req: RequestAdmin,
    @Param('id') id: string,
    @Body() datos: ActualizarReporteAdminDto,
  ) {
    return this.adminService.actualizarReporte(req.user.id, id, datos);
  }

  @Get('limites')
  limites() {
    return this.adminService.obtenerLimites();
  }

  @Patch('limites')
  actualizarLimites(@Req() req: RequestAdmin, @Body() datos: ActualizarLimitesDto) {
    return this.adminService.actualizarLimites(req.user.id, datos);
  }

  @Get('proyectos')
  proyectos() {
    return this.adminService.listarProyectos();
  }

  @Post('proyectos')
  crearProyecto(@Req() req: RequestAdmin, @Body() datos: CrearProyectoIntegradoDto) {
    return this.adminService.crearProyecto(req.user.id, datos);
  }

  @Patch('proyectos/:id')
  actualizarProyecto(
    @Req() req: RequestAdmin,
    @Param('id') id: string,
    @Body() datos: ActualizarProyectoIntegradoDto,
  ) {
    return this.adminService.actualizarProyecto(req.user.id, id, datos);
  }

  @Patch('proyectos/:id/estado')
  cambiarEstadoProyecto(
    @Req() req: RequestAdmin,
    @Param('id') id: string,
    @Body() datos: CambiarEstadoProyectoDto,
  ) {
    return this.adminService.cambiarEstadoProyecto(req.user.id, id, datos.activo);
  }

  @Post('proyectos/:id/validar')
  validarProyecto(@Req() req: RequestAdmin, @Param('id') id: string) {
    return this.adminService.validarProyecto(req.user.id, id);
  }

  @Post('proyectos/:id/rotar-secreto')
  rotarSecretoProyecto(@Req() req: RequestAdmin, @Param('id') id: string) {
    return this.adminService.rotarSecretoProyecto(req.user.id, id);
  }

  @Get('actividad')
  actividad(@Query('limite') limite?: string) {
    return this.adminService.listarActividad(limite);
  }
}
