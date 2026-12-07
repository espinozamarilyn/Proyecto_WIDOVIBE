import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { randomUUID } from 'crypto';

import { UsuariosService } from './usuarios.service';
import { ActualizarPerfilDto } from './dto/actualizar-perfil.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

const carpetaPerfiles = join(process.cwd(), 'uploads', 'perfiles');
mkdirSync(carpetaPerfiles, { recursive: true });

const tiposFoto: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

@Controller('usuarios')
@UseGuards(JwtAuthGuard)
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Get('perfil')
  obtenerPerfil(@Req() req: any) {
    return this.usuariosService.obtenerPerfil(req.user.id);
  }

  @Patch('perfil')
  actualizarPerfil(@Req() req: any, @Body() dto: ActualizarPerfilDto) {
    return this.usuariosService.actualizarPerfil(req.user.id, dto);
  }

  @Post('perfil/foto')
  @UseInterceptors(FileInterceptor('foto', {
    storage: diskStorage({
      destination: (_req, _file, callback) => callback(null, carpetaPerfiles),
      filename: (_req, file, callback) => {
        const extension = extname(file.originalname).toLowerCase();
        callback(null, `${randomUUID()}${extension}`);
      },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
      const extension = extname(file.originalname).toLowerCase();
      if (!tiposFoto[extension] || tiposFoto[extension] !== file.mimetype) {
        return callback(new BadRequestException('Solo se permiten imágenes JPG, PNG o WEBP.'), false);
      }
      callback(null, true);
    },
  }))
  subirFoto(@Req() req: any, @UploadedFile() foto: Express.Multer.File) {
    return this.usuariosService.actualizarFotoPerfil(req.user.id, foto);
  }

  @Delete('perfil/foto')
  eliminarFoto(@Req() req: any) {
    return this.usuariosService.eliminarFotoPerfil(req.user.id);
  }

  @Get('buscar')
  buscarUsuarios(@Req() req: any, @Query('busqueda') busqueda: string) {
    return this.usuariosService.buscarUsuarios(busqueda, req.user.id);
  }

  @Get(':usuarioId/perfil-publico')
  obtenerPerfilPublico(@Req() req: any, @Param('usuarioId') usuarioId: string) {
    return this.usuariosService.obtenerPerfilPublico(usuarioId, req.user.id);
  }
}
