
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';
import { ComunidadesService } from './comunidades.service';
import { CrearComunidadDto } from './dto/crear-comunidad.dto';
import { ActualizarComunidadDto } from './dto/actualizar-comunidad.dto';
import { AgregarMiembroDto } from './dto/agregar-miembro.dto';
import { ActualizarRolMiembroDto } from './dto/actualizar-rol-miembro.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

interface RequestConUsuario extends Request {
  user: {
    id: string;
    correo: string;
    nombre_usuario: string;
    nombre_completo: string;
    rol: string;
  };
}

@Controller('comunidades')
export class ComunidadesController {
  constructor(
    private readonly comunidadesService: ComunidadesService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  crear(
    @Req() req: RequestConUsuario,
    @Body() datos: CrearComunidadDto,
  ) {
    return this.comunidadesService.crear(
      req.user.id,
      datos,
    );
  }

  @Get('publicas')
  listarPublicas() {
    return this.comunidadesService.listarPublicas();
  }

  @Get('mias')
  @UseGuards(JwtAuthGuard)
  listarMias(@Req() req: RequestConUsuario) {
    return this.comunidadesService.listarMias(req.user.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  obtenerPorId(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.obtenerPorId(id, req.user.id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  actualizar(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Body() datos: ActualizarComunidadDto,
  ) {
    return this.comunidadesService.actualizar(req.user.id, id, datos);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  eliminar(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.eliminar(req.user.id, id);
  }

  @Post(':id/miembros')
  @UseGuards(JwtAuthGuard)
  agregarMiembro(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Body() datos: AgregarMiembroDto,
  ) {
    return this.comunidadesService.agregarMiembro(req.user.id, id, datos);
  }

  @Patch(':id/miembros/:usuarioId/rol')
  @UseGuards(JwtAuthGuard)
  actualizarRolMiembro(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
    @Body() datos: ActualizarRolMiembroDto,
  ) {
    return this.comunidadesService.actualizarRolMiembro(
      req.user.id, id, usuarioId, datos,
    );
  }

  @Delete(':id/salir')
  @UseGuards(JwtAuthGuard)
  salir(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.salir(req.user.id, id);
  }

  @Post(':id/unirse')
  @UseGuards(JwtAuthGuard)
  unirse(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.unirsePublica(
      req.user.id,
      id,
    );
  }

  @Post(':id/solicitar-ingreso')
  @UseGuards(JwtAuthGuard)
  solicitarIngreso(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.solicitarIngreso(
      req.user.id,
      id,
    );
  }

  @Get(':id/solicitudes')
  @UseGuards(JwtAuthGuard)
  listarSolicitudes(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.listarSolicitudes(
      req.user.id,
      id,
    );
  }

  @Patch(':id/solicitudes/:usuarioId/aceptar')
  @UseGuards(JwtAuthGuard)
  aceptarSolicitud(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.comunidadesService.responderSolicitud(
      req.user.id,
      id,
      usuarioId,
      true,
    );
  }

  @Patch(':id/solicitudes/:usuarioId/rechazar')
  @UseGuards(JwtAuthGuard)
  rechazarSolicitud(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.comunidadesService.responderSolicitud(
      req.user.id,
      id,
      usuarioId,
      false,
    );
  }

  @Get(':id/miembros')
  @UseGuards(JwtAuthGuard)
  listarMiembros(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
  ) {
    return this.comunidadesService.listarMiembros(
      req.user.id,
      id,
    );
  }

  @Delete(':id/miembros/:usuarioId')
  @UseGuards(JwtAuthGuard)
  expulsarMiembro(
    @Req() req: RequestConUsuario,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.comunidadesService.expulsarMiembro(
      req.user.id,
      id,
      usuarioId,
    );
  }
}
