import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  DayQuery,
  KindBody,
  MethodsPatch,
  PayFirstDone,
  SavingsService,
  SplitQuery,
  WeekDone,
} from './savings.service.js';
import { Deposit, JarCard, JarPatch, JarsService, NewJar } from './jars.service.js';

@Controller('savings')
export class SavingsController {
  constructor(
    private readonly savings: SavingsService,
    private readonly jarsService: JarsService,
  ) {}

  @Get()
  overview(@CurrentUser() user: User, @ValidQuery(DayQuery) q: z.infer<typeof DayQuery>) {
    return this.savings.overview(user, q.day);
  }

  @Put()
  update(@CurrentUser() user: User, @ValidBody(MethodsPatch) b: MethodsPatch) {
    return this.savings.update(user, b);
  }

  @Get('split')
  split(@CurrentUser() user: User, @ValidQuery(SplitQuery) q: z.infer<typeof SplitQuery>) {
    return this.savings.splitMonth(user, q.month, q.day);
  }

  @Put('categories/:id')
  @HttpCode(204)
  kind(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(KindBody) b: z.infer<typeof KindBody>,
  ) {
    return this.savings.setKind(user, id, b.kind);
  }

  @Post('pay-first')
  @HttpCode(204)
  payFirst(@CurrentUser() user: User, @ValidBody(PayFirstDone) b: z.infer<typeof PayFirstDone>) {
    return this.savings.payFirstDone(user, b.month, b.done);
  }

  @Post('week52')
  @HttpCode(204)
  week(@CurrentUser() user: User, @ValidBody(WeekDone) b: z.infer<typeof WeekDone>) {
    return this.savings.weekDone(user, b.week, b.done);
  }

  @Get('jars')
  jars(@CurrentUser() user: User, @ValidQuery(DayQuery) q: z.infer<typeof DayQuery>) {
    return this.jarsService.list(user, q.day);
  }

  /** A jar with a goal, for a picture to share. */
  @Get('jars/:id/card')
  jarCard(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(JarCard) q: z.infer<typeof JarCard>,
  ) {
    return this.jarsService.card(user, id, { day: q.day, amounts: q.amounts === '1' });
  }

  @Post('jars')
  @Once()
  createJar(@CurrentUser() user: User, @ValidBody(NewJar) b: NewJar) {
    return this.jarsService.create(user, b);
  }

  @Patch('jars/:id')
  @HttpCode(204)
  updateJar(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(JarPatch) b: JarPatch,
  ) {
    return this.jarsService.update(user, id, b);
  }

  @Delete('jars/:id')
  @HttpCode(204)
  removeJar(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.jarsService.remove(user, id);
  }

  @Post('jars/:id/deposits')
  @Once()
  @HttpCode(204)
  deposit(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @ValidBody(Deposit) b: Deposit) {
    return this.jarsService.deposit(user, id, b);
  }
}
