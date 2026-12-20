import { Module } from '@nestjs/common';
import { DeedsModule } from '../badges/deeds.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { SavingsModule } from '../savings/savings.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [DeedsModule, InvestmentsModule, LoansModule, SavingsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
