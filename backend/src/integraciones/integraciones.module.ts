import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';
import { IntegracionesComunidadesService } from './integraciones-comunidades.service';
import { IntegracionesMeetService } from './integraciones-meet.service';
import { IntegracionClientGuard, IntegracionUsuarioGuard } from './integracion.guard';

@Module({
  imports: [AuthModule],
  controllers: [IntegracionesController],
  providers: [
    IntegracionesService,
    IntegracionesComunidadesService,
    IntegracionesMeetService,
    IntegracionClientGuard,
    IntegracionUsuarioGuard,
  ],
  exports: [IntegracionesService, IntegracionesComunidadesService, IntegracionesMeetService],
})
export class IntegracionesModule {}
