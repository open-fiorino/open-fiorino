import { Module } from '@nestjs/common';
import { AccountController } from './account.controller.js';
import { ExportService } from './export.service.js';

@Module({
  controllers: [AccountController],
  providers: [ExportService],
})
export class AccountModule {}
