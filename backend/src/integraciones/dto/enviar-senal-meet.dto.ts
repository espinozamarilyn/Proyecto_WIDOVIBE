import { IsIn, IsObject, IsString, MaxLength, MinLength } from 'class-validator';

export class EnviarSenalMeetDto {
  @IsString() @MinLength(1) @MaxLength(30)
  destinatarioId!: string;

  @IsIn(['offer', 'answer', 'ice'])
  tipo!: 'offer' | 'answer' | 'ice';

  @IsObject()
  payload!: Record<string, unknown>;
}
