import { Module } from '@nestjs/common';
import { DeedsModule } from '../badges/deeds.js';
import { BankModule } from '../bank/bank.module.js';
import { BudgetController } from './budget.controller.js';
import { BudgetService } from './budget.service.js';

@Module({
  imports: [BankModule, DeedsModule],
  controllers: [BudgetController],
  providers: [BudgetService],
})
export class BudgetModule {}
