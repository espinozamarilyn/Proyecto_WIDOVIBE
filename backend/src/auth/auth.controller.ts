import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';

import { AuthService } from './auth.service';
import { RegistroDto } from './dto/registro.dto';
import { LoginDto } from './dto/login.dto';
import { SolicitarRecuperacionDto } from './dto/solicitar-recuperacion.dto';
import { RestablecerContrasenaDto } from './dto/restablecer-contrasena.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

interface RequestAutenticado extends Request {
  user: {
    id: string;
    correo: string;
    nombre_usuario: string;
    nombre_completo: string;
    rol: string;
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('registro')
  registrar(@Body() datos: RegistroDto) {
    return this.authService.registrar(datos);
  }

  @Post('login')
  login(@Body() datos: LoginDto) {
    return this.authService.login(datos);
  }

  @Post('solicitar-recuperacion')
  solicitarRecuperacion(@Body() datos: SolicitarRecuperacionDto) {
    return this.authService.solicitarRecuperacion(datos.correo);
  }

  @Post('restablecer-contrasena')
  restablecerContrasena(@Body() datos: RestablecerContrasenaDto) {
    return this.authService.restablecerContrasena(
      datos.token,
      datos.password,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  cerrarSesion(@Req() req: RequestAutenticado) {
    const authorization = req.headers.authorization;
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('Token requerido');
    return this.authService.cerrarSesion(req.user.id, token);
  }

  @UseGuards(JwtAuthGuard)
  @Get('perfil')
  obtenerPerfil(@Req() req: RequestAutenticado) {
    return this.authService.obtenerPerfil(req.user.id);
  }
}