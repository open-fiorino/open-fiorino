import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { today } from '../common/dates.js';
import { ExportService } from './export.service.js';

@Controller('account')
export class AccountController {
  constructor(private readonly exports: ExportService) {}

  @Get('export')
  async export(@CurrentUser() user: User, @Res({ passthrough: true }) res: Response) {
    const day = today();
    res.setHeader('Content-Disposition', `attachment; filename="bilans-${day}.json"`);
    return this.exports.everything(user);
  }
}
