import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CanalesService } from '../canales/canales.service';
import { ConfiguracionSistemaService } from '../admin/configuracion-sistema.service';
import { existsSync, unlinkSync, openSync, readSync, closeSync } from 'fs';

@Injectable()
export class ArchivosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly canalesService: CanalesService,
    private readonly configuracionSistema: ConfiguracionSistemaService,
  ) {}

  private convertirId(id: string): bigint {
    if (!/^[1-9]\d*$/.test(id)) {
      throw new BadRequestException(
        'El identificador no es válido',
      );
    }

    return BigInt(id);
  }

  private validarFirmaArchivo(archivo: Express.Multer.File): boolean {
    // Leer únicamente los primeros bytes evita cargar archivos completos en memoria.
    const descriptor = openSync(archivo.path, 'r');
    const cabecera = Buffer.alloc(16);
    const muestraTexto = Buffer.alloc(4096);
    let bytesCabecera = 0;
    let bytesTexto = 0;
    try {
      bytesCabecera = readSync(descriptor, cabecera, 0, cabecera.length, 0);
      if (archivo.mimetype === 'text/plain' || archivo.mimetype === 'text/csv') {
        bytesTexto = readSync(descriptor, muestraTexto, 0, muestraTexto.length, 0);
      }
    } finally {
      closeSync(descriptor);
    }
    const mime = archivo.mimetype;
    const firma = cabecera.subarray(0, bytesCabecera);

    if (mime === 'image/jpeg') return firma[0] === 0xff && firma[1] === 0xd8 && firma[2] === 0xff;
    if (mime === 'image/png') return firma.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (mime === 'image/gif') return firma.toString('ascii', 0, 4) === 'GIF8';
    if (mime === 'image/webp') return firma.toString('ascii', 0, 4) === 'RIFF' && firma.toString('ascii', 8, 12) === 'WEBP';
    if (mime === 'audio/webm') return firma[0] === 0x1a && firma[1] === 0x45 && firma[2] === 0xdf && firma[3] === 0xa3;
    if (mime === 'audio/ogg') return firma.toString('ascii', 0, 4) === 'OggS';
    if (mime === 'audio/mpeg') return firma.toString('ascii', 0, 3) === 'ID3' || (firma[0] === 0xff && (firma[1] & 0xe0) === 0xe0);
    if (mime === 'audio/wav') return firma.toString('ascii', 0, 4) === 'RIFF' && firma.toString('ascii', 8, 12) === 'WAVE';
    if (mime === 'audio/mp4') return firma.toString('ascii', 4, 8) === 'ftyp';
    if (mime === 'application/pdf') return firma.toString('ascii', 0, 5) === '%PDF-';
    if (mime.startsWith('application/vnd.openxmlformats-officedocument.')) return firma[0] === 0x50 && firma[1] === 0x4b;
    if (mime === 'text/plain' || mime === 'text/csv') return !muestraTexto.subarray(0, bytesTexto).includes(0);
    if (mime === 'application/msword' || mime === 'application/vnd.ms-excel' || mime === 'application/vnd.ms-powerpoint') {
      return firma.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    }
    return false;
  }

  private async verificarAccesoMensaje(
    mensajeId: bigint,
    usuarioId: bigint,
  ) {
    const mensaje = await this.prisma.mensajes.findUnique({
      where: { id: mensajeId },
      select: {
        id: true,
        remitente_id: true,
        conversacion_id: true,
        canal_id: true,
      },
    });

    if (!mensaje) {
      throw new NotFoundException('El mensaje no existe');
    }

    // Los mensajes de canales deben respetar el permiso de lectura.
    if (mensaje.canal_id !== null) {
      await this.canalesService.verificarPermiso(
        usuarioId.toString(),
        mensaje.canal_id.toString(),
        'puede_ver',
      );

      return mensaje;
    }

    if (mensaje.conversacion_id !== null) {
      const participante =
        await this.prisma.participantes_conversacion.findUnique({
          where: {
            conversacion_id_usuario_id: {
              conversacion_id: mensaje.conversacion_id,
              usuario_id: usuarioId,
            },
          },
          select: { retirado_en: true },
        });

      if (participante && participante.retirado_en === null) {
        return mensaje;
      }
    }

    throw new ForbiddenException(
      'No tienes permiso para acceder a los archivos de este mensaje',
    );
  }

  async crear(
    usuarioIdString: string,
    mensajeIdString: string,
    archivo: Express.Multer.File,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const mensajeId = this.convertirId(mensajeIdString);

    if (!archivo) {
      throw new BadRequestException(
        'Debes seleccionar un archivo',
      );
    }

    try {
      const mensaje = await this.prisma.mensajes.findUnique({
        where: { id: mensajeId },
        select: {
          id: true,
          remitente_id: true,
          canal_id: true,
          conversacion_id: true,
        },
      });

      if (!mensaje) {
        throw new NotFoundException('El mensaje no existe');
      }

      // Verificar permisos de adjuntos según el tipo de conversación.
      if (mensaje.canal_id !== null) {
        await this.canalesService.verificarPermiso(
          usuarioIdString,
          mensaje.canal_id.toString(),
          'puede_adjuntar',
        );
      } else if (mensaje.conversacion_id !== null) {
        const participante = await this.prisma.participantes_conversacion.findUnique({
          where: {
            conversacion_id_usuario_id: {
              conversacion_id: mensaje.conversacion_id,
              usuario_id: usuarioId,
            },
          },
          select: { puede_adjuntar_archivos: true, retirado_en: true },
        });
        if (!participante || participante.retirado_en !== null || !participante.puede_adjuntar_archivos) {
          throw new ForbiddenException('No tienes permiso para adjuntar archivos en esta conversación');
        }
      }

      if (mensaje.remitente_id !== usuarioId) {
        throw new ForbiddenException(
          'Solo puedes adjuntar archivos a tus propios mensajes',
        );
      }

      const limites = await this.configuracionSistema.obtener();
      const tamanoMaximoBytes = limites.tamanoMaximoArchivoMb * 1024 * 1024;
      if (archivo.size > tamanoMaximoBytes) {
        throw new BadRequestException(`El archivo supera el límite actual de ${limites.tamanoMaximoArchivoMb} MB.`);
      }

      if (!this.validarFirmaArchivo(archivo)) {
        throw new BadRequestException('El contenido del archivo no coincide con su tipo declarado');
      }

      const adjunto = await this.prisma.archivos_adjuntos.create({
        data: {
          mensaje_id: mensajeId,
          nombre_original: archivo.originalname,
          nombre_almacenado: archivo.filename,
          ruta_archivo: archivo.path,
          tipo_mime: archivo.mimetype,
          tamano_bytes: BigInt(archivo.size),
          estado_validacion: 'aprobado',
        },
      });

      return this.serializar(adjunto);
    } catch (error) {
      if (existsSync(archivo.path)) {
        unlinkSync(archivo.path);
      }

      throw error;
    }
  }

  async listarPorMensaje(
    usuarioIdString: string,
    mensajeIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const mensajeId = this.convertirId(mensajeIdString);

    await this.verificarAccesoMensaje(mensajeId, usuarioId);

    const archivos = await this.prisma.archivos_adjuntos.findMany({
      where: { mensaje_id: mensajeId, estado_validacion: 'aprobado' },
      orderBy: { creado_en: 'asc' },
    });

    return archivos.map((archivo) => this.serializar(archivo));
  }

  async obtenerParaDescargar(
    usuarioIdString: string,
    archivoIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const archivoId = this.convertirId(archivoIdString);

    const archivo = await this.prisma.archivos_adjuntos.findUnique({
      where: { id: archivoId },
    });

    if (!archivo || archivo.estado_validacion !== 'aprobado') {
      throw new NotFoundException(
        'El archivo adjunto no existe o no está validado',
      );
    }

    await this.verificarAccesoMensaje(
      archivo.mensaje_id,
      usuarioId,
    );

    if (!existsSync(archivo.ruta_archivo)) {
      throw new NotFoundException(
        'El archivo físico no existe',
      );
    }

    return archivo;
  }

  async eliminar(
    usuarioIdString: string,
    archivoIdString: string,
  ) {
    const usuarioId = this.convertirId(usuarioIdString);
    const archivoId = this.convertirId(archivoIdString);

    const archivo = await this.prisma.archivos_adjuntos.findUnique({
      where: { id: archivoId },
      include: {
        mensajes: {
          select: {
            remitente_id: true,
            canal_id: true,
          },
        },
      },
    });

    if (!archivo) {
      throw new NotFoundException(
        'El archivo adjunto no existe',
      );
    }

    if (archivo.mensajes.canal_id !== null) {
      await this.canalesService.verificarPermiso(
        usuarioIdString,
        archivo.mensajes.canal_id.toString(),
        'puede_ver',
      );
    }

    if (archivo.mensajes.remitente_id !== usuarioId) {
      throw new ForbiddenException(
        'Solo el autor del mensaje puede eliminar este archivo',
      );
    }

    await this.prisma.archivos_adjuntos.delete({
      where: { id: archivoId },
    });

    if (existsSync(archivo.ruta_archivo)) {
      unlinkSync(archivo.ruta_archivo);
    }

    return {
      mensaje: 'Archivo adjunto eliminado correctamente',
      id: archivoId.toString(),
    };
  }

  private serializar(archivo: any) {
    return {
      id: archivo.id.toString(),
      mensajeId: archivo.mensaje_id.toString(),
      nombreOriginal: archivo.nombre_original,
      nombreAlmacenado: archivo.nombre_almacenado,
      tipoMime: archivo.tipo_mime,
      tamanoBytes: archivo.tamano_bytes.toString(),
      estadoValidacion: archivo.estado_validacion,
      creadoEn: archivo.creado_en,
    };
  }
}