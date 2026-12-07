import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { createHash } from 'crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { EventosSistemaService } from '../../admin/eventos-sistema.service';

interface JwtPayload {
  sub: string;
  correo: string;
  nombre_usuario: string;
  nombre_completo: string;
  rol: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly prisma: PrismaService,
    configService: ConfigService,
    private readonly eventosSistema: EventosSistemaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
      passReqToCallback: true,
    });
  }

  async validate(request: Request, payload: JwtPayload) {
    let usuarioId: bigint;

    try {
      usuarioId = BigInt(payload.sub);
    } catch {
      throw new UnauthorizedException('Token inválido');
    }

    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('Sesión no válida');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const sesion = await this.prisma.sesiones.findFirst({
      where: { usuario_id: usuarioId, token_hash: tokenHash, revocada: false, expira_en: { gt: new Date() } },
      select: { id: true },
    });
    if (!sesion) throw new UnauthorizedException('La sesión expiró o fue cerrada. Inicia sesión nuevamente.');

    const usuario = await this.prisma.usuarios.findUnique({
      where: {
        id: usuarioId,
      },
      select: {
        id: true,
        correo: true,
        nombre_usuario: true,
        nombre_completo: true,
        rol: true,
        estado: true,
        suspendido_hasta: true,
      },
    });

    if (usuario?.estado === 'suspendido' && usuario.suspendido_hasta && usuario.suspendido_hasta <= new Date()) {
      await this.prisma.usuarios.updateMany({
        where: { id: usuarioId, estado: 'suspendido', suspendido_hasta: { lte: new Date() } },
        data: { estado: 'activo', suspendido_hasta: null },
      });
      usuario.estado = 'activo';
      void this.eventosSistema.registrar({
        categoria: 'uso', nivel: 'info', origen: 'autenticacion',
        codigo: 'suspension_expirada',
        detalle: 'Una suspensión temporal venció y la cuenta fue reactivada automáticamente.',
        usuarioId: usuario.id.toString(),
      });
    }

    if (!usuario || usuario.estado !== 'activo') {
      throw new UnauthorizedException(
        'La cuenta no existe o no está activa',
      );
    }

    return {
      id: usuario.id.toString(),
      correo: usuario.correo,
      nombre_usuario: usuario.nombre_usuario,
      nombre_completo: usuario.nombre_completo,
      rol: usuario.rol,
    };
  }
}