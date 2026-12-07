import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { MeetService } from './meet.service';
import { MeetGateway } from './meet.gateway';
import { CrearReunionDto } from './dto/crear-reunion.dto';
import { InvitarReunionDto } from './dto/invitar-reunion.dto';

interface RequestAutenticado extends Request {
  user: { id: string };
}

@UseGuards(JwtAuthGuard)
@Controller('meet')
export class MeetController {
  constructor(
    private readonly meetService: MeetService,
    private readonly meetGateway: MeetGateway,
  ) {}

  @Get('contactos')
  contactos(@Req() req: RequestAutenticado) {
    return this.meetService.listarContactos(req.user.id);
  }

  @Get('rooms')
  listar(@Req() req: RequestAutenticado) {
    return this.meetService.listarMias(req.user.id);
  }

  @Post('rooms')
  crear(@Req() req: RequestAutenticado, @Body() datos: CrearReunionDto) {
    return this.meetService.crear(req.user.id, datos);
  }

  @Get('rooms/:codigo')
  obtener(@Req() req: RequestAutenticado, @Param('codigo') codigo: string) {
    return this.meetService.obtener(codigo, req.user.id);
  }

  @Post('rooms/:codigo/join')
  unirse(@Req() req: RequestAutenticado, @Param('codigo') codigo: string) {
    return this.meetService.unirse(codigo, req.user.id);
  }

  @Post('rooms/:codigo/leave')
  salir(@Req() req: RequestAutenticado, @Param('codigo') codigo: string) {
    return this.meetService.salir(codigo, req.user.id);
  }

  @Post('rooms/:codigo/end')
  async finalizar(
    @Req() req: RequestAutenticado,
    @Param('codigo') codigo: string,
  ) {
    const resultado = await this.meetService.finalizar(codigo, req.user.id);
    this.meetGateway.notificarFinalizacion(codigo);
    return resultado;
  }

  @Post('rooms/:codigo/invite')
  async invitar(
    @Req() req: RequestAutenticado,
    @Param('codigo') codigo: string,
    @Body() datos: InvitarReunionDto,
  ) {
    const resultado = await this.meetService.invitar(
      codigo,
      req.user.id,
      datos.invitadosIds,
    );
    this.meetGateway.notificarInvitados(datos.invitadosIds, {
      codigo,
      nombre: resultado.nombre,
    });
    return resultado;
  }
}
