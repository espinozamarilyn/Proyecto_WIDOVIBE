import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ActualizarProyectoIntegradoDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  nombre?: string;

  @IsOptional() @IsString() @MaxLength(500)
  descripcion?: string;

  @IsOptional() @IsString() @MaxLength(500)
  urlBaseApi?: string;

  @IsOptional() @IsString() @MaxLength(500)
  urlWebsocket?: string;

  @IsOptional() @IsString() @MaxLength(500)
  origenPermitido?: string;

  @IsOptional() @IsIn(['interno', 'externo'])
  adaptadorPersistencia?: 'interno' | 'externo';

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9)
  @IsIn(['session:create', 'profile:read', 'chat:read', 'chat:write', 'chat:reply', 'community:read', 'community:write', 'meet:read', 'meet:write'], { each: true })
  permisos?: string[];
}
