import { Controller, Get } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ValidQuery } from '../common/zod.js';
import { BudgetQuery, BudgetService } from './budget.service.js';

@Controller('budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get()
  month(@CurrentUser() user: User, @ValidQuery(BudgetQuery) q: z.infer<typeof BudgetQuery>) {
    return this.budget.month(user, q.month);
  }
}
