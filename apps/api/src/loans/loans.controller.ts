import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { LoansService, NewEvent, NewLoan, SimulationQuery } from './loans.service.js';

@Controller('loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.loans.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: User, @ValidBody(NewLoan) b: NewLoan) {
    return this.loans.create(user.id, b);
  }

  @Get(':id')
  details(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.details(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.remove(user.id, id);
  }

  @Post(':id/events')
  addEvent(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(NewEvent) b: NewEvent,
  ) {
    return this.loans.addEvent(user.id, id, b);
  }

  @Delete(':id/events/:eventId')
  @HttpCode(204)
  removeEvent(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.loans.removeEvent(user.id, id, eventId);
  }

  @Get(':id/simulate')
  simulate(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(SimulationQuery) q: z.infer<typeof SimulationQuery>,
  ) {
    return this.loans.simulate(user.id, id, q);
  }
}
