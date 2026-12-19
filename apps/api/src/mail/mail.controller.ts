import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { ValidBody } from '../common/zod.js';
import { Login, Mailbox, MailService, MESSAGES, NewPassword, PasswordPatch } from './mail.service.js';

/** The person's own mailbox and PDF passwords; what it imports lands in the accounts they may change. */
@Controller('mail')
export class MailController {
  constructor(private readonly mail: MailService) {}

  @Get()
  status(@CurrentUser() user: User) {
    return this.mail.status(user);
  }

  @Post('test')
  @HttpCode(200)
  test(@CurrentUser() user: User, @ValidBody(Login) body: z.infer<typeof Login>) {
    return this.mail.test(user, body);
  }

  @Put('mailbox')
  save(@CurrentUser() user: User, @ValidBody(Mailbox) body: z.infer<typeof Mailbox>) {
    return this.mail.save(user, body);
  }

  @Delete('mailbox')
  @HttpCode(204)
  remove(@CurrentUser() user: User) {
    return this.mail.remove(user);
  }

  @Post('check')
  @HttpCode(200)
  check(@CurrentUser() user: User) {
    return this.mail.check(user);
  }

  @Get('messages')
  messages(@CurrentUser() user: User, @ListParams(MESSAGES) query: ListQuery) {
    return this.mail.messages(user, query);
  }

  @Get('passwords')
  passwords(@CurrentUser() user: User) {
    return this.mail.passwords(user);
  }

  @Post('passwords')
  addPassword(@CurrentUser() user: User, @ValidBody(NewPassword) body: z.infer<typeof NewPassword>) {
    return this.mail.addPassword(user, body);
  }

  @Patch('passwords/:id')
  @HttpCode(204)
  updatePassword(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(PasswordPatch) body: z.infer<typeof PasswordPatch>,
  ) {
    return this.mail.updatePassword(user, id, body);
  }

  @Delete('passwords/:id')
  @HttpCode(204)
  removePassword(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.mail.removePassword(user, id);
  }
}
