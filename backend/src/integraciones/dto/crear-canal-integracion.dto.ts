import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CrearCanalIntegracionDto {
  @IsString() @MinLength(1) @MaxLength(100)
  nombre!: string;

  @IsOptional() @IsString() @MaxLength(255)
  descripcion?: string;

  @IsOptional() @IsIn(['texto', 'anuncios'])
  tipo?: 'texto' | 'anuncios';
}
