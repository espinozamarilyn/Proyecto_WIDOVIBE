import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';

import { ConversacionesService } from './conversaciones.service';

import { CrearConversacionIndividualDto } from './dto/crear-conversacion-individual.dto';
import { CrearConversacionGrupalDto } from './dto/crear-conversacion-grupal.dto';
import { ActualizarConversacionDto } from './dto/actualizar-conversacion.dto';
import { AgregarParticipantesDto } from './dto/agregar-participantes.dto';
import { ActualizarPermisosParticipanteDto } from './dto/actualizar-permisos-participante.dto';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

interface RequestAutenticado extends Request {
  user: {
    id: string;
    correo: string;
    nombre_usuario: string;
    nombre_completo: string;
    rol: string;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('conversaciones')
export class ConversacionesController {
  constructor(
    private readonly conversacionesService: ConversacionesService,
  ) {}

  // Crear conversación individual
  @Post('individual')
  crearIndividual(
    @Req() req: RequestAutenticado,
    @Body() datos: CrearConversacionIndividualDto,
  ) {
    return this.conversacionesService.crearIndividual(
      req.user.id,
      datos.contactoId,
    );
  }

  // Crear conversación grupal
  @Post('grupal')
  crearGrupal(
    @Req() req: RequestAutenticado,
    @Body() datos: CrearConversacionGrupalDto,
  ) {
    return this.conversacionesService.crearGrupal(
      req.user.id,
      datos,
    );
  }

  // Listar conversaciones
  @Get()
  listar(@Req() req: RequestAutenticado) {
    return this.conversacionesService.listar(req.user.id);
  }

  @Patch(':id')
  actualizarGrupo(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
    @Body() datos: ActualizarConversacionDto,
  ) {
    return this.conversacionesService.actualizarGrupo(req.user.id, id, datos);
  }

  @Post(':id/participantes')
  agregarParticipantes(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
    @Body() datos: AgregarParticipantesDto,
  ) {
    return this.conversacionesService.agregarParticipantes(req.user.id, id, datos.participantesIds);
  }

  @Delete(':id/participantes/:usuarioId')
  retirarParticipante(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.conversacionesService.retirarParticipante(req.user.id, id, usuarioId);
  }

  @Patch(':id/participantes/:usuarioId/permisos')
  actualizarPermisosParticipante(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
    @Param('usuarioId') usuarioId: string,
    @Body() datos: ActualizarPermisosParticipanteDto,
  ) {
    return this.conversacionesService.actualizarPermisosParticipante(req.user.id, id, usuarioId, datos);
  }

  @Delete(':id')
  eliminarGrupo(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
  ) {
    return this.conversacionesService.eliminarGrupo(req.user.id, id);
  }

  // Buscar por nombre, participantes o contenido de mensajes.
  @Get('buscar')
  buscar(
    @Req() req: RequestAutenticado,
    @Query('q') termino = '',
  ) {
    return this.conversacionesService.buscar(req.user.id, termino);
  }

  // Consultar una conversación
  @Get(':id')
  obtenerPorId(
    @Req() req: RequestAutenticado,
    @Param('id') id: string,
  ) {
    return this.conversacionesService.obtenerPorId(
      req.user.id,
      id,
    );
  }
}