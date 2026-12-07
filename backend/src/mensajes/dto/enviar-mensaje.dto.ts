import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  IsIn,
} from 'class-validator';

export class EnviarMensajeDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(10000)
  contenido!: string;

  @IsOptional()
  @IsUUID()
  claveIdempotencia?: string;

  @IsOptional()
  @IsIn(['texto', 'archivo'])
  tipo?: 'texto' | 'archivo';
}