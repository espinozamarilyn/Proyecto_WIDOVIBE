import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListarReportesAdminDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(50)
  limite = 20;

  @IsOptional()
  @IsIn(['pendiente', 'en_revision', 'resuelto'])
  estado?: 'pendiente' | 'en_revision' | 'resuelto';
}
