import { IsIn } from 'class-validator';

export class ResponderSolicitudComunidadDto {
  @IsIn(['aceptada', 'rechazada'])
  estado!: 'aceptada' | 'rechazada';
}
