import { IsEmail, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';

export class CrearSesionIntegracionDto {
  @IsString() @MinLength(1) @MaxLength(120)
  usuarioExternoId!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  nombre!: string;

  @IsOptional() @IsEmail() @MaxLength(150)
  correo?: string;

  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500)
  fotoUrl?: string;
}
