import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { existsSync, readFileSync, unlinkSync } from 'fs';
import { join, basename } from 'path';
import { ActualizarPerfilDto } from './dto/actualizar-perfil.dto';

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  private convertirId(id: string): bigint {
    try {
      const convertido = BigInt(id);

      if (convertido <= 0n) {
        throw new Error();
      }

      return convertido;
    } catch {
      throw new BadRequestException('ID de usuario inválido');
    }
  }

  async obtenerPerfil(usuarioId: string) {
    const id = this.convertirId(usuarioId);

    const usuario = await this.prisma.usuarios.findUnique({
      where: { id },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        correo: true,
        foto_perfil: true,
        biografia: true,
        estado: true,
        rol: true,
        creado_en: true,
      },
    });

    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.formatearUsuario(usuario);
  }

  async obtenerPerfilPublico(usuarioId: string, solicitanteId: string) {
    const objetivo = this.convertirId(usuarioId);
    const solicitante = this.convertirId(solicitanteId);
    if (objetivo === solicitante) return this.obtenerPerfil(solicitanteId);

    const usuario = await this.prisma.usuarios.findUnique({
      where: { id: objetivo },
      select: {
        id: true, nombre_completo: true, nombre_usuario: true,
        foto_perfil: true, biografia: true, estado: true,
        configuracion_usuario: { select: { privacidad_perfil: true } },
      },
    });
    if (!usuario || usuario.estado !== 'activo') {
      throw new NotFoundException('El usuario no está disponible.');
    }

    const bloqueo = await this.prisma.bloqueos.findFirst({
      where: { OR: [
        { usuario_id: solicitante, bloqueado_id: objetivo },
        { usuario_id: objetivo, bloqueado_id: solicitante },
      ] },
      select: { usuario_id: true },
    });
    if (bloqueo) throw new NotFoundException('El perfil no está disponible.');

    const privacidad = usuario.configuracion_usuario?.privacidad_perfil ?? 'publico';
    if (privacidad !== 'publico') {
      const relacion = await this.prisma.solicitudes_contacto.findFirst({
        where: { estado: 'aceptada', OR: [
          { remitente_id: solicitante, destinatario_id: objetivo },
          { remitente_id: objetivo, destinatario_id: solicitante },
        ] },
        select: { id: true },
      });
      if (!relacion || privacidad === 'privado') {
        throw new NotFoundException('Este usuario limita la visibilidad de su perfil.');
      }
    }

    return {
      id: usuario.id.toString(),
      nombre_completo: usuario.nombre_completo,
      nombre_usuario: usuario.nombre_usuario,
      foto_perfil: usuario.foto_perfil,
      biografia: usuario.biografia,
    };
  }

  async actualizarPerfil(
    usuarioId: string,
    dto: ActualizarPerfilDto,
  ) {
    const id = this.convertirId(usuarioId);

    if (Object.keys(dto).length === 0) {
      throw new BadRequestException(
        'Debes proporcionar al menos un campo para actualizar',
      );
    }

    const nombreUsuario = dto.nombre_usuario?.trim();
    const nombreCompleto = dto.nombre_completo?.trim();
    const biografia = dto.biografia?.trim();

    // Revalidar después de quitar espacios: IsNotEmpty no considera
    // inválida una cadena compuesta únicamente por espacios.
    if (dto.nombre_completo !== undefined) {
      if (typeof dto.nombre_completo !== 'string' || !nombreCompleto || nombreCompleto.length < 2 || nombreCompleto.length > 120) {
        throw new BadRequestException('El nombre completo debe tener entre 2 y 120 caracteres y no puede estar vacío.');
      }
    }

    if (dto.nombre_usuario !== undefined) {
      if (typeof dto.nombre_usuario !== 'string' || !nombreUsuario || nombreUsuario.length < 3 || nombreUsuario.length > 40 || !/^[a-zA-Z0-9_.]+$/.test(nombreUsuario)) {
        throw new BadRequestException('El nombre de usuario debe tener entre 3 y 40 caracteres y solo puede contener letras, números, puntos y guiones bajos.');
      }
    }

    if (dto.biografia !== undefined && typeof dto.biografia !== 'string') {
      throw new BadRequestException('La biografía debe ser un texto válido.');
    }

    if (nombreUsuario) {
      const existente = await this.prisma.usuarios.findFirst({
        where: {
          nombre_usuario: nombreUsuario,
          NOT: { id },
        },
      });

      if (existente) {
        throw new ConflictException(
          'El nombre de usuario ya está registrado',
        );
      }
    }

    const usuario = await this.prisma.usuarios.update({
      where: { id },
      data: {
        ...(dto.nombre_completo !== undefined && {
          nombre_completo: nombreCompleto,
        }),
        ...(dto.nombre_usuario !== undefined && {
          nombre_usuario: nombreUsuario,
        }),
        ...(dto.biografia !== undefined && {
          biografia: biografia || null,
        }),
      },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        correo: true,
        foto_perfil: true,
        biografia: true,
        estado: true,
        rol: true,
        creado_en: true,
      },
    });

    return this.formatearUsuario(usuario);
  }

  async actualizarFotoPerfil(usuarioId: string, archivo: Express.Multer.File) {
    const id = this.convertirId(usuarioId);
    if (!archivo) {
      throw new BadRequestException('Debes seleccionar una imagen.');
    }

    try {
      const firma = readFileSync(archivo.path).subarray(0, 12);
      const extension = archivo.originalname.toLowerCase().split('.').pop();
      const valida =
        (extension === 'jpg' || extension === 'jpeg') && firma[0] === 0xff && firma[1] === 0xd8 && firma[2] === 0xff ||
        extension === 'png' && firma.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        extension === 'webp' && firma.toString('ascii', 0, 4) === 'RIFF' && firma.toString('ascii', 8, 12) === 'WEBP';

      if (!valida) {
        throw new BadRequestException('El contenido del archivo no coincide con una imagen válida.');
      }

      const usuarioAnterior = await this.prisma.usuarios.findUnique({
        where: { id },
        select: { foto_perfil: true },
      });
      if (!usuarioAnterior) throw new NotFoundException('Usuario no encontrado');

      const basePublica = (process.env.PUBLIC_FILES_URL || 'http://localhost:3013/uploads/perfiles').replace(/\/+$/, '');
      const foto = `${basePublica}/${archivo.filename}`;
      const usuario = await this.prisma.usuarios.update({
        where: { id },
        data: { foto_perfil: foto },
        select: {
          id: true, nombre_completo: true, nombre_usuario: true, correo: true,
          foto_perfil: true, biografia: true, estado: true, rol: true,
          creado_en: true,
        },
      });

      this.eliminarArchivoAnterior(usuarioAnterior.foto_perfil);
      return this.formatearUsuario(usuario);
    } catch (error) {
      if (existsSync(archivo.path)) unlinkSync(archivo.path);
      throw error;
    }
  }

  async eliminarFotoPerfil(usuarioId: string) {
    const id = this.convertirId(usuarioId);
    const usuarioAnterior = await this.prisma.usuarios.findUnique({
      where: { id }, select: { foto_perfil: true },
    });
    if (!usuarioAnterior) throw new NotFoundException('Usuario no encontrado');

    const usuario = await this.prisma.usuarios.update({
      where: { id }, data: { foto_perfil: null },
      select: {
        id: true, nombre_completo: true, nombre_usuario: true, correo: true,
        foto_perfil: true, biografia: true, estado: true, rol: true,
        creado_en: true,
      },
    });
    this.eliminarArchivoAnterior(usuarioAnterior.foto_perfil);
    return this.formatearUsuario(usuario);
  }

  private eliminarArchivoAnterior(url: string | null): void {
    if (!url) return;
    try {
      const nombre = basename(new URL(url).pathname);
      if (!nombre || nombre === '.' || nombre === '..') return;
      const ruta = join(process.cwd(), 'uploads', 'perfiles', nombre);
      if (existsSync(ruta)) unlinkSync(ruta);
    } catch {
      // Las fotos externas no se eliminan del servidor.
    }
  }

  async buscarUsuarios(busqueda: string, usuarioId: string) {
    const id = this.convertirId(usuarioId);
    const termino = busqueda?.trim();

    if (!termino || termino.length < 2) {
      throw new BadRequestException(
        'La búsqueda debe contener al menos 2 caracteres',
      );
    }

    // Solo se consideran contactos con relación aceptada para respetar
    // perfiles cuya visibilidad está configurada como "contactos".
    const solicitudesAceptadas = await this.prisma.solicitudes_contacto.findMany({
      where: {
        estado: 'aceptada',
        OR: [
          { remitente_id: id },
          { destinatario_id: id },
        ],
      },
      select: {
        remitente_id: true,
        destinatario_id: true,
      },
    });

    const contactosIds = solicitudesAceptadas.map((solicitud) =>
      solicitud.remitente_id === id
        ? solicitud.destinatario_id
        : solicitud.remitente_id,
    );

    const usuarios = await this.prisma.usuarios.findMany({
      where: {
        id: { not: id },
        estado: 'activo',
        AND: [
          {
            OR: [
              // Un perfil sin fila de configuración conserva el valor
              // predeterminado del producto: público.
              { configuracion_usuario: { is: null } },
              { configuracion_usuario: { is: { privacidad_perfil: 'publico' } } },
              ...(contactosIds.length
                ? [{
                    id: { in: contactosIds },
                    configuracion_usuario: { is: { privacidad_perfil: 'contactos' as const } },
                  }]
                : []),
            ],
          },
          // No permitir descubrir a usuarios que hayan bloqueado al actor
          // ni a quienes el actor haya bloqueado.
          {
            bloqueos_bloqueos_usuario_idTousuarios: {
              none: { bloqueado_id: id },
            },
          },
          {
            bloqueos_bloqueos_bloqueado_idTousuarios: {
              none: { usuario_id: id },
            },
          },
          {
            OR: [
              { nombre_usuario: { contains: termino } },
              { nombre_completo: { contains: termino } },
            ],
          },
        ],
      },
      select: {
        id: true,
        nombre_completo: true,
        nombre_usuario: true,
        foto_perfil: true,
        biografia: true,
      },
      orderBy: { nombre_usuario: 'asc' },
      take: 20,
    });

    return usuarios.map((usuario) => this.formatearUsuario(usuario));
  }

  private formatearUsuario(usuario: any) {
    return {
      ...usuario,
      id: usuario.id.toString(),
    };
  }
}