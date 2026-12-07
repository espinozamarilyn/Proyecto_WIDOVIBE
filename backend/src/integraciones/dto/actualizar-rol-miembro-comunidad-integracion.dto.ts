import { IsIn } from 'class-validator';

export class ActualizarRolMiembroComunidadIntegracionDto {
  @IsIn(['administrador', 'miembro'])
  rol!: 'administrador' | 'miembro';
}
