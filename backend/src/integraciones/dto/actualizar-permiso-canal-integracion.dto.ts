import { IsBoolean, IsIn, IsOptional } from 'class-validator';

export class ActualizarPermisoCanalIntegracionDto {
  @IsIn(['administrador', 'miembro'])
  rol!: 'administrador' | 'miembro';

  @IsOptional() @IsBoolean()
  puedeVer?: boolean;

  @IsOptional() @IsBoolean()
  puedeEscribir?: boolean;

  @IsOptional() @IsBoolean()
  puedeAdministrar?: boolean;
}
