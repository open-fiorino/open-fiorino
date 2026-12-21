import { Module } from '@nestjs/common';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { JarsModule } from './jars.module.js';
import { SavingsController } from './savings.controller.js';
import { SavingsService } from './savings.service.js';

@Module({
  imports: [EnvelopesModule, JarsModule],
  controllers: [SavingsController],
  providers: [SavingsService],
  exports: [JarsModule, SavingsService],
})
export class SavingsModule {}
