import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module.js';
import { DepositsModule } from '../deposits/deposits.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { SavingsModule } from '../savings/savings.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [BillsModule, DepositsModule, EnvelopesModule, InvestmentsModule, LayoutModule, SavingsModule],
  controllers: [RemindersController],
  providers: [RemindersService],
})
export class RemindersModule {}
