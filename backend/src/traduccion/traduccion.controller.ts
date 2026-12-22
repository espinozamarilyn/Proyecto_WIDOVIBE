import { Body, Controller, Get, NotFoundException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { TraducirTextosDto } from './dto/traducir-textos.dto';
import { TraduccionService } from './traduccion.service';

@Controller('traduccion')
export class TraduccionController {
  constructor(private readonly traduccionService: TraduccionService) {}

  @Get('estado')
  async estadoServicio() {
    if ((process.env.NODE_ENV || '').toLowerCase() === 'production') {
      throw new NotFoundException();
    }
    return this.traduccionService.diagnosticarServicio();
  }

  @Post('quechua')
  traducirQuechua(@Body() datos: TraducirTextosDto, @Req() request: Request) {
    const ip = request.ip || request.socket.remoteAddress || 'ip-desconocida';
    return this.traduccionService.traducirAlQuechua(datos.textos, ip);
  }
}
