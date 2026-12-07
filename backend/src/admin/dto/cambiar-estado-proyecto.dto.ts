import { IsBoolean } from 'class-validator';

export class CambiarEstadoProyectoDto {
  @IsBoolean()
  activo!: boolean;
}
