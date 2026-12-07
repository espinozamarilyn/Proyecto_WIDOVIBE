import { Module } from '@nestjs/common';

import { MensajesController } from './mensajes.controller';
import { MensajesService } from './mensajes.service';
import { MensajesGateway } from './mensajes.gateway';

import { CanalesModule } from '../canales/canales.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    CanalesModule,
    AuthModule,
  ],
  controllers: [
    MensajesController,
  ],
  providers: [
    MensajesService,
    MensajesGateway,
  ],
  exports: [
    MensajesService,
  ],
})
export class MensajesModule {}