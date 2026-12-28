import { Module } from '@nestjs/common';
import { DepositsModule } from '../deposits/deposits.module.js';
import { BankModule } from '../bank/bank.module.js';
import { BillsModule } from '../bills/bills.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { SavingsModule } from '../savings/savings.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [
    BankModule,
    BillsModule,
    DepositsModule,
    EnvelopesModule,
    InvestmentsModule,
    LayoutModule,
    LoansModule,
    SavingsModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
