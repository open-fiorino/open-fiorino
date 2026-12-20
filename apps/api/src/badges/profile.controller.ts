import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AppInvites } from '../auth/app-invites.js';
import { CurrentUser, Public } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { clientOf } from '../auth/client.js';
import { ADULTS, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { ProfilePatch, ProfileService } from './profile.service.js';

@Controller('profile')
@Roles(...ADULTS)
export class ProfileController {
  constructor(
    private readonly profile: ProfileService,
    private readonly invites: AppInvites,
  ) {}

  @Get()
  settings(@CurrentUser() user: User) {
    return this.profile.settings(user);
  }

  @Patch()
  change(@CurrentUser() user: User, @ValidBody(ProfilePatch) body: ProfilePatch) {
    return this.profile.change(user, body);
  }

  @Post('link')
  makeLink(@CurrentUser() user: User) {
    return this.profile.makeLink(user);
  }

  @Delete('link')
  removeLink(@CurrentUser() user: User) {
    return this.profile.removeLink(user);
  }

  /** Invitations to the app, each to an account with a home of its own. */
  @Get('invites')
  list(@CurrentUser() user: User) {
    return this.invites.list(user);
  }

  @Post('invites')
  invite(@CurrentUser() user: User) {
    return this.invites.create(user);
  }

  @Delete('invites/:id')
  @HttpCode(204)
  revoke(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.invites.revoke(user, id);
  }
}

/** What people without an account get: only a `PublicProfile`. */
@Controller('public')
@Public()
export class PublicController {
  constructor(private readonly profile: ProfileService) {}

  @Get('profiles/:link')
  byLink(@Param('link') link: string, @Req() req: Request) {
    return this.profile.byLink(link, clientOf(req));
  }

  /** Who invites to a home. */
  @Get('home-invites/:token')
  home(@Param('token') token: string, @Req() req: Request) {
    return this.profile.inviting('home', token, clientOf(req));
  }

  /** Who invites to the app. */
  @Get('app-invites/:token')
  app(@Param('token') token: string, @Req() req: Request) {
    return this.profile.inviting('app', token, clientOf(req));
  }
}
