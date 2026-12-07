import { IsBoolean, IsOptional } from 'class-validator';

export class ActualizarPermisosParticipanteDto {
  @IsOptional()
  @IsBoolean()
  puedeEnviarMensajes?: boolean;

  @IsOptional()
  @IsBoolean()
  puedeAdjuntarArchivos?: boolean;

  @IsOptional()
  @IsBoolean()
  puedeInvitar?: boolean;
}
