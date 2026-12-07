import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CrearComunidadIntegracionDto {
  @IsString() @MinLength(2) @MaxLength(120)
  nombre!: string;

  @IsOptional() @IsString() @MaxLength(2000)
  descripcion?: string;

  @IsOptional() @IsIn(['publica', 'privada'])
  privacidad?: 'publica' | 'privada';
}
