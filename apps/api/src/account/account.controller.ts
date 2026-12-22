import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Deeds } from '../badges/deeds.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { today } from '../common/dates.js';
import { ExportService } from './export.service.js';

@Controller('account')
export class AccountController {
  constructor(
    private readonly exports: ExportService,
    private readonly deeds: Deeds,
  ) {}

  @Get('export')
  @Roles(...IMPORTERS)
  async export(@CurrentUser() user: User, @Res({ passthrough: true }) res: Response) {
    const day = today();
    res.setHeader('Content-Disposition', `attachment; filename="openfiorino-${day}.json"`);
    const all = await this.exports.everything(user);
    await this.deeds.did(user, 'export');
    return all;
  }
}
