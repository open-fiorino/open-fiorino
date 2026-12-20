import { Controller, Get, HttpCode, Param, ParseIntPipe, Put } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { HideRule, PersonalQuery, Privacy, PrivacyService } from './privacy.service.js';

@Controller('bank')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Put('transactions/:id/privacy')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  set(@CurrentUser() user: User, @Param('id', ParseIntPipe) txId: number, @ValidBody(Privacy) b: Privacy) {
    return this.privacy.set(user, txId, b);
  }

  @Get('hidden')
  mine(@CurrentUser() user: User) {
    return this.privacy.mine(user);
  }

  @Get('personal')
  personal(@CurrentUser() user: User, @ValidQuery(PersonalQuery) q: { month: string }) {
    return this.privacy.personal(user, q.month);
  }

  @Get('hide-rule')
  rule(@CurrentUser() user: User) {
    return this.privacy.rule(user);
  }

  @Put('hide-rule')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  setRule(@CurrentUser() user: User, @ValidBody(HideRule) b: HideRule) {
    return this.privacy.setRule(user, b);
  }
}
