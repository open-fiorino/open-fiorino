import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { BillsQuery, BillsService, NewBill } from './bills.service.js';

@Controller('bills')
export class BillsController {
  constructor(private readonly bills: BillsService) {}

  @Get()
  overview(@CurrentUser() user: User, @ValidQuery(BillsQuery) q: z.infer<typeof BillsQuery>) {
    return this.bills.overview(user, q.day);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(NewBill) b: NewBill) {
    return this.bills.create(user, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bills.remove(user, id);
  }
}
