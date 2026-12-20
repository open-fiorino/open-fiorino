import { Controller, Delete, Get, Header, HttpCode, Param, ParseIntPipe, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { ReliefPaid, ReliefService, ReliefSettings } from './relief.service.js';
import { LossInput, Pit8c, TaxService } from './tax.service.js';

const Year = new ParseIntPipe();

@Controller('tax')
export class TaxController {
  constructor(
    private readonly tax: TaxService,
    private readonly relief: ReliefService,
  ) {}

  @Get('years')
  years(@CurrentUser() user: User) {
    return this.tax.years(user);
  }

  @Get('pit38/:year')
  pit38(@CurrentUser() user: User, @Param('year', Year) year: number) {
    return this.tax.pit38(user, year);
  }

  @Get('pit38/:year/csv')
  @Roles(...IMPORTERS)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  csv(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Content-Disposition', `attachment; filename="pit-38-${year}.csv"`);
    return this.tax.csv(user, year);
  }

  @Put('pit38/:year/pit8c')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  pit8c(@CurrentUser() user: User, @Param('year', Year) year: number, @ValidBody(Pit8c) b: Pit8c) {
    return this.tax.savePit8c(user, year, b);
  }

  @Put('losses/:year')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  loss(@CurrentUser() user: User, @Param('year', Year) year: number, @ValidBody(LossInput) b: LossInput) {
    return this.tax.saveLoss(user, year, b);
  }

  @Delete('losses/:year')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  removeLoss(@CurrentUser() user: User, @Param('year', Year) year: number) {
    return this.tax.removeLoss(user, year);
  }

  @Get('relief/:year')
  reliefYear(@CurrentUser() user: User, @Param('year', Year) year: number) {
    return this.relief.year(user, year);
  }

  @Put('relief/:year/settings')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  reliefSettings(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @ValidBody(ReliefSettings) b: ReliefSettings,
  ) {
    return this.relief.saveSettings(user, year, b);
  }

  @Put('relief/:year/accounts/:id')
  @HttpCode(204)
  reliefPaid(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @Param('id', Year) id: number,
    @ValidBody(ReliefPaid) b: ReliefPaid,
  ) {
    return this.relief.savePaid(user, id, year, b);
  }
}
