import { IsIn } from 'class-validator';

export class ActualizarEstadoIntegracionDto {
  @IsIn(['abierta', 'cerrada'])
  estado!: 'abierta' | 'cerrada';
}
