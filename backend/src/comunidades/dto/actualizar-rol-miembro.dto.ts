import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class ActualizarRolMiembroDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(['administrador', 'miembro'])
  rol!: string;
}
