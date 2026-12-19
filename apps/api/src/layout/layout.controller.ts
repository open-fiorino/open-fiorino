import { Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { Dashboard, FeatureParam, FeaturesPatch, LayoutService } from './layout.service.js';
import { problem } from '../i18n/texts.js';

@Controller('layout')
export class LayoutController {
  constructor(private readonly layout: LayoutService) {}

  @Get()
  get(@CurrentUser() user: User) {
    return this.layout.get(user);
  }

  @Patch('features')
  @Roles(...EVERYONE)
  features(@CurrentUser() user: User, @ValidBody(FeaturesPatch) b: z.infer<typeof FeaturesPatch>) {
    return this.layout.setFeatures(user, b);
  }

  @Post('features/:id/later')
  @Roles(...EVERYONE)
  later(@CurrentUser() user: User, @Param('id') id: string) {
    const f = FeatureParam.safeParse(id);
    if (!f.success) throw new NotFoundException(problem('layout.noFeature'));
    return this.layout.later(user, f.data);
  }

  @Put('dashboard')
  @Roles(...EVERYONE)
  dashboard(@CurrentUser() user: User, @ValidBody(Dashboard) b: Dashboard) {
    return this.layout.setDashboard(user, b);
  }

  @Delete('dashboard')
  @Roles(...EVERYONE)
  reset(@CurrentUser() user: User) {
    return this.layout.setDashboard(user, null);
  }
}
