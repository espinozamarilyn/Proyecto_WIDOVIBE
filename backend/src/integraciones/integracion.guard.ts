import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

export interface IntegracionClaims {
  typ: 'integration_client' | 'integration_user';
  projectId: string;
  scopes: string[];
  integrationUserId?: string;
  externalUserId?: string;
}

@Injectable()
export class IntegracionClientGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const token = this.token(req.headers.authorization);
    let claims: IntegracionClaims;
    try { claims = await this.jwt.verifyAsync<IntegracionClaims>(token); }
    catch { throw new UnauthorizedException('Credencial de integración inválida o vencida.'); }
    if (claims.typ !== 'integration_client' || !/^\d+$/.test(claims.projectId)) {
      throw new UnauthorizedException('Se requiere una credencial de aplicación.');
    }
    const proyecto = await this.prisma.proyectos_integrados.findUnique({
      where: { id: BigInt(claims.projectId) }, select: { estado: true, origen_permitido: true },
    });
    if (!proyecto || proyecto.estado !== 'activo') throw new ForbiddenException('La aplicación integrada está inactiva.');
    this.validarOrigen(req.headers.origin, proyecto.origen_permitido);
    const permisos = await this.prisma.$queryRaw<Array<{ permiso: string }>>`
      SELECT permiso FROM proyectos_integrados_permisos WHERE proyecto_id = ${BigInt(claims.projectId)}
    `;
    claims.scopes = (claims.scopes ?? []).filter((scope) => permisos.some((item) => item.permiso === scope));
    req.integracion = claims;
    return true;
  }

  protected token(authorization?: string): string {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Se requiere una credencial Bearer.');
    return authorization.slice(7).trim();
  }

  protected validarOrigen(origen: string | undefined, permitido: string): void {
    const permitidos = permitido.split(',').map((item) => item.trim()).filter(Boolean);
    if (origen && !permitidos.includes(origen)) throw new ForbiddenException('El origen no está autorizado para esta aplicación.');
  }
}

@Injectable()
export class IntegracionUsuarioGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authorization: string | undefined = req.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Se requiere una sesión integrada.');
    let claims: IntegracionClaims;
    try { claims = await this.jwt.verifyAsync<IntegracionClaims>(authorization.slice(7).trim()); }
    catch { throw new UnauthorizedException('La sesión integrada expiró o no es válida.'); }
    if (claims.typ !== 'integration_user' || !/^\d+$/.test(claims.projectId) || !/^\d+$/.test(claims.integrationUserId || '')) {
      throw new UnauthorizedException('La sesión integrada no tiene el formato esperado.');
    }
    const proyecto = await this.prisma.proyectos_integrados.findUnique({
      where: { id: BigInt(claims.projectId) }, select: { estado: true, origen_permitido: true },
    });
    if (!proyecto || proyecto.estado !== 'activo') throw new ForbiddenException('La aplicación integrada está inactiva.');
    const origenesPermitidos = proyecto.origen_permitido.split(',').map((item) => item.trim()).filter(Boolean);
    if (req.headers.origin && !origenesPermitidos.includes(req.headers.origin)) {
      throw new ForbiddenException('El origen no está autorizado para esta aplicación.');
    }
    const integrationUserId = claims.integrationUserId;
    if (!integrationUserId) throw new UnauthorizedException('La sesión integrada no identifica al usuario.');
    const usuario = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM integraciones_usuarios
      WHERE id = ${BigInt(integrationUserId)}
        AND proyecto_id = ${BigInt(claims.projectId)}
        AND usuario_externo_id = ${claims.externalUserId ?? ''}
      LIMIT 1
    `;
    if (!usuario.length) throw new UnauthorizedException('La identidad externa ya no está disponible.');
    const permisos = await this.prisma.$queryRaw<Array<{ permiso: string }>>`
      SELECT permiso FROM proyectos_integrados_permisos WHERE proyecto_id = ${BigInt(claims.projectId)}
    `;
    claims.scopes = (claims.scopes ?? []).filter((scope) => permisos.some((item) => item.permiso === scope));
    req.integracion = claims;
    return true;
  }
}
