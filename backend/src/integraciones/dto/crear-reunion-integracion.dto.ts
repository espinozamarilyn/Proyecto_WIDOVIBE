import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CrearReunionIntegracionDto {
  @IsString() @MinLength(2) @MaxLength(100)
  nombre!: string;

  @IsOptional() @IsBoolean()
  accesoPorEnlace?: boolean;
}
