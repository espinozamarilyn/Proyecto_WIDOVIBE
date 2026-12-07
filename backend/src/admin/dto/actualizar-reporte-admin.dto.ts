import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ActualizarReporteAdminDto {
  @IsIn(['pendiente', 'en_revision', 'resuelto'])
  estado!: 'pendiente' | 'en_revision' | 'resuelto';

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  resolucion?: string;
}
