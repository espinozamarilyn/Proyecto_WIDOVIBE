import { ArrayMaxSize, IsArray, ArrayMinSize, IsString } from 'class-validator';

export class InvitarReunionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  invitadosIds!: string[];
}
