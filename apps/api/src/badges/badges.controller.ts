import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { BadgePrefs, BadgesService } from './badges.service.js';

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

  @Get('prefs')
  async prefs(@CurrentUser() user: User) {
    const { off, streaks } = await this.badges.prefs(user);
    return { off, streaks };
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
