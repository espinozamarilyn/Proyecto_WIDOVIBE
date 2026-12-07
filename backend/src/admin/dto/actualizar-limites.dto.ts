import { IsInt, Max, Min } from 'class-validator';

export class ActualizarLimitesDto {
  @IsInt() @Min(1) @Max(100)
  tamanoMaximoArchivoMb!: number;

  @IsInt() @Min(100) @Max(10000)
  maximoCaracteresMensaje!: number;

  @IsInt() @Min(1) @Max(300)
  mensajesPorMinuto!: number;

  @IsInt() @Min(1) @Max(20)
  reunionesActivasPorUsuario!: number;
}
