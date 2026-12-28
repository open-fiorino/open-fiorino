import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { DepositBody, DepositsService, EndBody, OutlookQuery, TransfersQuery } from './deposits.service.js';

@Controller('deposits')
export class DepositsController {
  constructor(private readonly deposits: DepositsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.deposits.list(user);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(DepositBody) b: DepositBody) {
    return this.deposits.create(user, b);
  }

  @Get('outlook')
  outlook(@ValidQuery(OutlookQuery) q: OutlookQuery) {
    return this.deposits.outlook(q);
  }

  @Get('transfers')
  transfers(@CurrentUser() user: User, @ValidQuery(TransfersQuery) q: TransfersQuery) {
    return this.deposits.matches(user, q);
  }

  @Get(':id')
  details(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.deposits.details(user, id);
  }

  @Put(':id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(DepositBody) b: DepositBody,
  ) {
    return this.deposits.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.deposits.remove(user, id);
  }

  @Post(':id/end')
  @HttpCode(200)
  end(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @ValidBody(EndBody) b: EndBody) {
    return this.deposits.end(user, id, b);
  }

  @Delete(':id/end')
  @HttpCode(204)
  reopen(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.deposits.reopen(user, id);
  }
}
