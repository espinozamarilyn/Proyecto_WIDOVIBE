import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class ListarUsuariosAdminDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pagina = 1;

  @IsOptional() @Type(() => Number) @IsInt() @Min(5) @Max(100)
  limite = 20;

  @IsOptional() @IsString() @MaxLength(120)
  busqueda?: string;

  @IsOptional() @IsIn(['activo', 'suspendido', 'bloqueado'])
  estado?: 'activo' | 'suspendido' | 'bloqueado';
}
