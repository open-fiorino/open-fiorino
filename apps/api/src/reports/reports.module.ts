import { Module } from '@nestjs/common';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [InvestmentsModule, LoansModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
