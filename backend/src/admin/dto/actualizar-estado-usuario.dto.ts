import { IsIn, IsInt, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class ActualizarEstadoUsuarioDto {
  @IsIn(['activo', 'suspendido', 'bloqueado'])
  estado!: 'activo' | 'suspendido' | 'bloqueado';

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  motivo!: string;

  @ValidateIf((datos: ActualizarEstadoUsuarioDto) => datos.estado === 'suspendido')
  @IsInt()
  @Min(1)
  @Max(365)
  duracionDias!: number;
}
