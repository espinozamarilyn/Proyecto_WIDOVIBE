import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { PrismaModule } from './prisma/prisma.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';

import { ContactosModule } from './contactos/contactos.module';
import { BloqueosModule } from './bloqueos/bloqueos.module';
import { ConversacionesModule } from './conversaciones/conversaciones.module';
import { MensajesModule } from './mensajes/mensajes.module';
import { ComunidadesModule } from './comunidades/comunidades.module';
import { CanalesModule } from './canales/canales.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { ReportesModule } from './reportes/reportes.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { ConfiguracionModule } from './configuracion/configuracion.module';
import { ArchivosModule } from './archivos/archivos.module';
import { MeetModule } from './meet/meet.module';
import { IntegracionesModule } from './integraciones/integraciones.module';
import { TraduccionModule } from './traduccion/traduccion.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    PrismaModule,
    AdminModule,
    AuthModule,
    ContactosModule,
    BloqueosModule,
    ConversacionesModule,
    MensajesModule,
    ComunidadesModule,
    CanalesModule,
    NotificacionesModule,
    ReportesModule,
    UsuariosModule,
    ConfiguracionModule,
    ArchivosModule,
    MeetModule,
    IntegracionesModule,
    TraduccionModule,
  ],

  controllers: [AppController],

  providers: [AppService],
})
export class AppModule {}
