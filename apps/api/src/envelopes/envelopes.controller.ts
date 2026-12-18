import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  EnvelopePatch,
  EnvelopesService,
  MonthQuery,
  Move,
  NewEnvelope,
  Start,
} from './envelopes.service.js';

@Controller('envelopes')
export class EnvelopesController {
  constructor(private readonly envelopes: EnvelopesService) {}

  @Get()
  month(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.month(user.id, q.month);
  }

  @Get('proposal')
  proposal(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.proposal(user.id, q.month);
  }

  @Post()
  create(@CurrentUser() user: User, @ValidBody(NewEnvelope) b: NewEnvelope) {
    return this.envelopes.create(user.id, b);
  }

  @Post('start')
  start(@CurrentUser() user: User, @ValidBody(Start) b: Start) {
    return this.envelopes.start(user.id, b);
  }

  @Post('move')
  move(@CurrentUser() user: User, @ValidBody(Move) b: Move) {
    return this.envelopes.move(user.id, b);
  }

  @Post('copy')
  copy(@CurrentUser() user: User, @ValidBody(MonthQuery) b: z.infer<typeof MonthQuery>) {
    return this.envelopes.copy(user.id, b.month);
  }

  @Patch(':id')
  @HttpCode(204)
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(EnvelopePatch) b: EnvelopePatch,
  ) {
    return this.envelopes.update(user.id, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.envelopes.remove(user.id, id);
  }
}
