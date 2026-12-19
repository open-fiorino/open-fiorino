import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  Close,
  Kinds,
  NewReminder,
  RemindersQuery,
  RemindersService,
  Seen,
  Snooze,
} from './reminders.service.js';

/** Personal: every role keeps its own reminders. */
@Controller('reminders')
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get()
  list(@CurrentUser() user: User, @ValidQuery(RemindersQuery) q: z.infer<typeof RemindersQuery>) {
    return this.reminders.list(user, q.day);
  }

  @Post()
  @Once()
  @Roles(...EVERYONE)
  create(@CurrentUser() user: User, @ValidBody(NewReminder) b: NewReminder) {
    return this.reminders.create(user, b);
  }

  @Delete(':id')
  @Roles(...EVERYONE)
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.reminders.remove(user, id);
  }

  @Post('snooze')
  @Roles(...EVERYONE)
  @HttpCode(200)
  snooze(@CurrentUser() user: User, @ValidBody(Snooze) b: z.infer<typeof Snooze>) {
    return this.reminders.snooze(user, b.key, b.day);
  }

  @Post('close')
  @Roles(...EVERYONE)
  @HttpCode(204)
  close(@CurrentUser() user: User, @ValidBody(Close) b: z.infer<typeof Close>) {
    return this.reminders.close(user, b.key);
  }

  @Post('seen')
  @Roles(...EVERYONE)
  @HttpCode(204)
  seen(@CurrentUser() user: User, @ValidBody(Seen) b: z.infer<typeof Seen>) {
    return this.reminders.seen(user, b.keys);
  }

  @Put('kinds')
  @Roles(...EVERYONE)
  kinds(@CurrentUser() user: User, @ValidBody(Kinds) b: z.infer<typeof Kinds>) {
    return this.reminders.setOff(user, b.off);
  }
}
