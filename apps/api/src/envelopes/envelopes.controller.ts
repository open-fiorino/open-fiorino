import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  Cover,
  Distribute,
  EnvelopePatch,
  EnvelopesService,
  MonthQuery,
  Move,
  NewEnvelope,
  Next,
  Start,
  Uncover,
  UndoNext,
} from './envelopes.service.js';

@Controller('envelopes')
export class EnvelopesController {
  constructor(private readonly envelopes: EnvelopesService) {}

  @Get()
  month(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.month(user, q.month);
  }

  @Get('proposal')
  proposal(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.proposal(user, q.month);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(NewEnvelope) b: NewEnvelope) {
    return this.envelopes.create(user, b);
  }

  @Post('start')
  start(@CurrentUser() user: User, @ValidBody(Start) b: Start) {
    return this.envelopes.start(user, b);
  }

  @Post('move')
  @Once()
  move(@CurrentUser() user: User, @ValidBody(Move) b: Move) {
    return this.envelopes.move(user, b);
  }

  @Post('cover')
  @Once()
  cover(@CurrentUser() user: User, @ValidBody(Cover) b: Cover) {
    return this.envelopes.cover(user, b);
  }

  @Post('uncover')
  uncover(@CurrentUser() user: User, @ValidBody(Uncover) b: Uncover) {
    return this.envelopes.uncover(user, b);
  }

  @Post('distribute')
  @Once()
  distribute(@CurrentUser() user: User, @ValidBody(Distribute) b: Distribute) {
    return this.envelopes.distribute(user, b);
  }

  @Post('next')
  next(@CurrentUser() user: User, @ValidBody(Next) b: Next) {
    return this.envelopes.next(user, b);
  }

  @Post('next/undo')
  undoNext(@CurrentUser() user: User, @ValidBody(UndoNext) b: UndoNext) {
    return this.envelopes.undoNext(user, b);
  }

  @Post('copy')
  copy(@CurrentUser() user: User, @ValidBody(MonthQuery) b: z.infer<typeof MonthQuery>) {
    return this.envelopes.copy(user, b.month);
  }

  @Patch(':id')
  @HttpCode(204)
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(EnvelopePatch) b: EnvelopePatch,
  ) {
    return this.envelopes.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.envelopes.remove(user, id);
  }
}
