import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { ValidBody } from '../common/zod.js';
import { ChatService, Question, THREADS } from './chat.service.js';

/** "Ask OpenFiorino": personal, so every role may ask; it only reads what the person sees. */
@Roles(...EVERYONE)
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  status(@CurrentUser() user: User) {
    return this.chat.status(user);
  }

  @Post('consent')
  consent(@CurrentUser() user: User) {
    return this.chat.consent(user);
  }

  @Delete('consent')
  @HttpCode(204)
  withdraw(@CurrentUser() user: User) {
    return this.chat.withdraw(user);
  }

  @Get('threads')
  threads(@CurrentUser() user: User, @ListParams(THREADS) query: ListQuery) {
    return this.chat.threads(user, query);
  }

  @Get('threads/:id')
  thread(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.chat.thread(user, id);
  }

  @Delete('threads/:id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.chat.remove(user, id);
  }

  @Post('ask')
  ask(@CurrentUser() user: User, @ValidBody(Question) q: Question) {
    return this.chat.ask(user, q);
  }
}
