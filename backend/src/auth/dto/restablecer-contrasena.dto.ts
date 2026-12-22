import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RestablecerContrasenaDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/i, {
    message: 'El enlace de recuperación no es válido o ha expirado.',
  })
  token!: string;

  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres.' })
  @MaxLength(72, { message: 'La contraseña no puede superar los 72 caracteres.' })
  password!: string;
}
