import { Controller, Get, Param, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, Public } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { clientOf } from '../auth/client.js';
import { ADULTS, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { ProfilePatch, ProfileService } from './profile.service.js';

@Controller('profile')
@Roles(...ADULTS)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  settings(@CurrentUser() user: User) {
    return this.profile.settings(user);
  }

  @Patch()
  change(@CurrentUser() user: User, @ValidBody(ProfilePatch) body: ProfilePatch) {
    return this.profile.change(user, body);
  }
}

/** What people without an account get: only the `PublicProfile` of who invites them to a home. */
@Controller('public')
@Public()
export class PublicController {
  constructor(private readonly profile: ProfileService) {}

  /** Who invites to a home. */
  @Get('home-invites/:token')
  home(@Param('token') token: string, @Req() req: Request) {
    return this.profile.inviting(token, clientOf(req));
  }
}
