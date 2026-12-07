import { Module } from '@nestjs/common';
import { TraduccionController } from './traduccion.controller';
import { TraduccionService } from './traduccion.service';

@Module({
  controllers: [TraduccionController],
  providers: [TraduccionService],
})
export class TraduccionModule {}
