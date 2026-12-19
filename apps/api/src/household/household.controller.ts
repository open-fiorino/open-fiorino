import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import { CurrentUser, sessionToken } from '../auth/auth.guard.js';
import { AuthService, type User } from '../auth/auth.service.js';
import { ADULTS, EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import {
  Defaults,
  HouseholdService,
  NewInvite,
  RoleChange,
  Visibility,
  WhoseBody,
} from './household.service.js';

@Controller('household')
export class HouseholdController {
  constructor(
    private readonly household: HouseholdService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  overview(@CurrentUser() user: User) {
    return this.household.overview(user);
  }

  @Post('invites')
  @Roles('owner')
  invite(@CurrentUser() user: User, @ValidBody(NewInvite) b: NewInvite) {
    return this.household.invite(user, b);
  }

  @Delete('invites/:id')
  @Roles('owner')
  @HttpCode(204)
  revokeInvite(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.household.revokeInvite(user, id);
  }

  @Patch('members/:id')
  @Roles('owner')
  @HttpCode(204)
  setRole(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(RoleChange) b: z.infer<typeof RoleChange>,
  ) {
    return this.household.setRole(user, id, b.role, b.password);
  }

  @Post('members/:id/revoke')
  @Roles('owner')
  @HttpCode(204)
  revoke(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.household.revoke(user, id);
  }

  @Post('members/:id/restore')
  @Roles('owner')
  @HttpCode(204)
  restore(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.household.restore(user, id);
  }

  @Get('members/:id/preview')
  @Roles('owner')
  preview(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.household.preview(user, id);
  }

  @Get('visibility')
  @Roles(...ADULTS)
  visibility(@CurrentUser() user: User) {
    return this.household.visibility(user);
  }

  @Put('visibility')
  @HttpCode(204)
  setVisibility(@CurrentUser() user: User, @ValidBody(Visibility) b: Visibility) {
    return this.household.setVisibility(user, b);
  }

  @Put('default')
  @Roles(...EVERYONE)
  @HttpCode(204)
  setDefault(@CurrentUser() user: User, @ValidBody(Defaults) b: z.infer<typeof Defaults>) {
    return this.household.setDefault(user, b.defaultLevel);
  }

  /** "Whose money" for this device; every screen reads it on its next request. */
  @Put('whose')
  @Roles(...EVERYONE)
  @HttpCode(204)
  async setWhose(
    @CurrentUser() user: User,
    @Req() req: Request,
    @ValidBody(WhoseBody) b: z.infer<typeof WhoseBody>,
  ) {
    await this.auth.setWhose(sessionToken(req) ?? '', await this.household.checkWhose(user, b.whose));
  }
}
