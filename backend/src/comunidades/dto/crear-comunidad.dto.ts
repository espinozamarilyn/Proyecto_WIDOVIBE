
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  IsIn,
  IsArray,
  ArrayMaxSize,
  Matches,
} from 'class-validator';

export class CrearComunidadDto {
  @IsNotEmpty()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  descripcion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imagen?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  categoria?: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(['publica', 'privada'])
  privacidad!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20, { message: 'Puedes invitar hasta 20 participantes al crear la comunidad' })
  @IsString({ each: true })
  @Matches(/^[1-9]\d*$/, { each: true, message: 'Cada ID de participante debe ser válido' })
  participantesIds?: string[];
}
