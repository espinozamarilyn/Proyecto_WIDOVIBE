import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      user?: { id?: string };
    }>();
    const userId = request.user?.id;

    if (!userId || !/^[1-9]\d*$/.test(userId)) {
      throw new ForbiddenException('No tienes permisos para acceder al panel.');
    }

    const user = await this.prisma.usuarios.findUnique({
      where: { id: BigInt(userId) },
      select: { rol: true, estado: true },
    });

    if (!user || user.estado !== 'activo' || user.rol !== 'administrador') {
      throw new ForbiddenException('Esta sección está reservada a administradores.');
    }

    return true;
  }
}
