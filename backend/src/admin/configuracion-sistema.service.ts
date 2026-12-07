import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface LimitesOperativos {
  tamanoMaximoArchivoMb: number;
  maximoCaracteresMensaje: number;
  mensajesPorMinuto: number;
  reunionesActivasPorUsuario: number;
  actualizadoEn: Date;
}

@Injectable()
export class ConfiguracionSistemaService {
  constructor(private readonly prisma: PrismaService) {}

  async obtener(): Promise<LimitesOperativos> {
    const configuracion = await this.prisma.configuracion_sistema.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });

    return {
      tamanoMaximoArchivoMb: configuracion.tamano_maximo_archivo_mb,
      maximoCaracteresMensaje: configuracion.maximo_caracteres_mensaje,
      mensajesPorMinuto: configuracion.mensajes_por_minuto,
      reunionesActivasPorUsuario: configuracion.reuniones_activas_por_usuario,
      actualizadoEn: configuracion.actualizado_en,
    };
  }

  async comprobarLimiteMensajes(usuarioId: bigint, longitudMensaje: number): Promise<void> {
    const limites = await this.obtener();
    if (longitudMensaje > limites.maximoCaracteresMensaje) {
      throw new BadRequestException(`El mensaje supera el límite actual de ${limites.maximoCaracteresMensaje} caracteres.`);
    }

    const desde = new Date(Date.now() - 60_000);
    const enviados = await this.prisma.mensajes.count({
      where: { remitente_id: usuarioId, creado_en: { gte: desde } },
    });
    if (enviados >= limites.mensajesPorMinuto) {
      throw new HttpException(
  `Alcanzaste el límite de ${limites.mensajesPorMinuto} mensajes por minuto. Inténtalo nuevamente en un momento.`,
  HttpStatus.TOO_MANY_REQUESTS,
);
    }
  }
}
