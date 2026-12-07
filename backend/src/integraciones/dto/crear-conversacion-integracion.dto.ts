import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CrearConversacionIntegracionDto {
  @IsOptional() @IsString() @MaxLength(160)
  asunto?: string;

  // IDs estables del sistema anfitrión; el backend verifica que todos pertenezcan al mismo proyecto.
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(49)
  @IsString({ each: true }) @MinLength(1, { each: true }) @MaxLength(120, { each: true })
  participantesUsuarioExternoIds?: string[];
}
