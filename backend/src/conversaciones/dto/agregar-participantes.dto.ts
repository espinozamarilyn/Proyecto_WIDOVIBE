import { ArrayMinSize, ArrayUnique, IsArray, IsString, Matches } from 'class-validator';

export class AgregarParticipantesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos un participante' })
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^[1-9]\d*$/, { each: true })
  participantesIds!: string[];
}
