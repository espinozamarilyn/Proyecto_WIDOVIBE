import { Body, Controller, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { TraducirTextosDto } from './dto/traducir-textos.dto';
import { TraduccionService } from './traduccion.service';

@Controller('traduccion')
export class TraduccionController {
  constructor(private readonly traduccionService: TraduccionService) {}

  @Post('quechua')
  traducirQuechua(@Body() datos: TraducirTextosDto, @Req() request: Request) {
    const ip = request.ip || request.socket.remoteAddress || 'ip-desconocida';
    return this.traduccionService.traducirAlQuechua(datos.textos, ip);
  }
}
