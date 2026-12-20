import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { BillsController } from './bills.controller.js';
import { BillsService } from './bills.service.js';

@Module({
  imports: [BankModule, EnvelopesModule, LayoutModule, LoansModule],
  controllers: [BillsController],
  providers: [BillsService],
  exports: [BillsService],
})
export class BillsModule {}
