import { Controller, Get } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Deeds } from '../badges/deeds.js';
import { ValidQuery } from '../common/zod.js';
import { BudgetQuery, BudgetService } from './budget.service.js';

@Controller('budget')
export class BudgetController {
  constructor(
    private readonly budget: BudgetService,
    private readonly deeds: Deeds,
  ) {}

  @Get()
  async month(@CurrentUser() user: User, @ValidQuery(BudgetQuery) q: z.infer<typeof BudgetQuery>) {
    const budget = await this.budget.month(user, q.month);
    if (budget.expenses > 0) await this.deeds.did(user, 'month', budget.month);
    return budget;
  }
}
