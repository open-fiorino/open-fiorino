import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { BadgePrefs, BadgesService, HideSign, ShowSigns, SignsQuery } from './badges.service.js';

@Controller('badges')
export class BadgesController {
  constructor(private readonly badges: BadgesService) {}

  @Get()
  screen(@CurrentUser() user: User) {
    return this.badges.screen(user);
  }

  @Get('news')
  news(@CurrentUser() user: User) {
    return this.badges.news(user);
  }

  @Get('signs')
  signs(@CurrentUser() user: User, @ValidQuery(SignsQuery) q: { day?: string }) {
    return this.badges.signs(user, q.day);
  }

  @Post('hide')
  @Roles(...EVERYONE)
  @HttpCode(204)
  hide(@CurrentUser() user: User, @ValidBody(HideSign) body: HideSign) {
    return this.badges.hide(user, body);
  }

  @Post('show')
  @Roles(...EVERYONE)
  @HttpCode(204)
  show(@CurrentUser() user: User, @ValidBody(ShowSigns) body: ShowSigns) {
    return this.badges.show(user, body);
  }

  @Get('prefs')
  async prefs(@CurrentUser() user: User) {
    const { off } = await this.badges.prefs(user);
    return { off };
  }

  @Patch('prefs')
  @Roles(...EVERYONE)
  setPrefs(@CurrentUser() user: User, @ValidBody(BadgePrefs) body: BadgePrefs) {
    return this.badges.setPrefs(user, body);
  }

  @Post('seen')
  @Roles(...EVERYONE)
  @HttpCode(204)
  seen(@CurrentUser() user: User) {
    return this.badges.seen(user);
  }
}
