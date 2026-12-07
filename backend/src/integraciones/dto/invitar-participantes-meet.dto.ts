import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsString, MaxLength, MinLength } from 'class-validator';

export class InvitarParticipantesMeetDto {
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @ArrayMaxSize(20)
  @IsString({ each: true }) @MinLength(1, { each: true }) @MaxLength(120, { each: true })
  usuarioExternoIds!: string[];
}
