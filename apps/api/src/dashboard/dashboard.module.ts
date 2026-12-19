import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [BankModule, EnvelopesModule, InvestmentsModule, LoansModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
