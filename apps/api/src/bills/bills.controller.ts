import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { Actual, BillPatch, BillsQuery, BillsService, NewBill } from './bills.service.js';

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

  @Patch(':id')
  @HttpCode(204)
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(BillPatch) b: BillPatch,
  ) {
    return this.bills.update(user, id, b);
  }

  @Put(':id/actual')
  @HttpCode(204)
  actual(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @ValidBody(Actual) b: Actual) {
    return this.bills.actual(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bills.remove(user, id);
  }
}
