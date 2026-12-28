import { Controller, Get } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ValidQuery } from '../common/zod.js';
import { DashboardQuery, DashboardService } from './dashboard.service.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  summary(@CurrentUser() user: User, @ValidQuery(DashboardQuery) q: z.infer<typeof DashboardQuery>) {
    return this.dashboard.summary(user, q.day);
  }

  @Get('lower')
  lower(@CurrentUser() user: User, @ValidQuery(DashboardQuery) q: z.infer<typeof DashboardQuery>) {
    return this.dashboard.lower(user, q.day);
  }
}
