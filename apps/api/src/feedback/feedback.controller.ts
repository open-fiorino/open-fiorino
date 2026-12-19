import { Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { Answer, FEEDBACK, FeedbackService, NewFeedback, SimilarQuery } from './feedback.service.js';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(@CurrentUser() user: User, @ListParams(FEEDBACK) query: ListQuery) {
    return this.feedback.list(user, query);
  }

  @Get('summary')
  summary(@CurrentUser() user: User) {
    return this.feedback.summary(user.id);
  }

  @Get('similar')
  similar(@CurrentUser() user: User, @ValidQuery(SimilarQuery) q: z.infer<typeof SimilarQuery>) {
    return this.feedback.similar(user.id, q.title);
  }

  @Post()
  @Once()
  @Roles(...EVERYONE)
  create(@CurrentUser() user: User, @ValidBody(NewFeedback) b: NewFeedback) {
    return this.feedback.create(user.id, b);
  }

  @Put(':id/vote')
  @Roles(...EVERYONE)
  vote(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.feedback.vote(user.id, id, true);
  }

  @Delete(':id/vote')
  @Roles(...EVERYONE)
  unvote(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.feedback.vote(user.id, id, false);
  }

  @Patch(':id')
  @Roles(...EVERYONE)
  answer(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @ValidBody(Answer) b: Answer) {
    return this.feedback.answer(user.id, id, b);
  }
}
