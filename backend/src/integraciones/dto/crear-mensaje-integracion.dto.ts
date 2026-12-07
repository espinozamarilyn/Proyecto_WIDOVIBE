import { IsString, MaxLength, MinLength } from 'class-validator';

export class CrearMensajeIntegracionDto {
  @IsString() @MinLength(1) @MaxLength(5000)
  contenido!: string;
}
