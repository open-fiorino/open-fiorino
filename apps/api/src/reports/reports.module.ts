import { Module } from '@nestjs/common';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { SavingsModule } from '../savings/savings.module.js';
import { ThingsModule } from '../things/things.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [InvestmentsModule, LoansModule, SavingsModule, ThingsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
