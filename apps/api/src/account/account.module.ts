import { Module } from '@nestjs/common';
import { DeedsModule } from '../badges/deeds.js';
import { AccountController } from './account.controller.js';
import { ExportService } from './export.service.js';

@Module({
  imports: [DeedsModule],
  controllers: [AccountController],
  providers: [ExportService],
})
export class AccountModule {}
