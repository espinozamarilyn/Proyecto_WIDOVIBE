import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { ConfiguracionSistemaService } from './configuracion-sistema.service';
import { EventosSistemaService } from './eventos-sistema.service';
import { SocketSessionRegistry } from './socket-session-registry.service';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AdminController],
  providers: [
    AdminService,
    AdminGuard,
    ConfiguracionSistemaService,
    EventosSistemaService,
    SocketSessionRegistry,
  ],
  exports: [
    AdminService,
    ConfiguracionSistemaService,
    EventosSistemaService,
    SocketSessionRegistry,
  ],
})
export class AdminModule {}
