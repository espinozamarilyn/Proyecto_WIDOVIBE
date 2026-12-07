import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MeetController } from './meet.controller';
import { MeetGateway } from './meet.gateway';
import { MeetService } from './meet.service';

@Module({
  imports: [AuthModule],
  controllers: [MeetController],
  providers: [MeetService, MeetGateway],
  exports: [MeetService, MeetGateway],
})
export class MeetModule {}
