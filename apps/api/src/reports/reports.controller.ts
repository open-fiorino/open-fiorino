import { Controller, Get, Header, Param, ParseIntPipe, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Deeds } from '../badges/deeds.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ValidQuery } from '../common/zod.js';
import { CsvQuery, ReportQuery, ReportsService, WealthCardQuery } from './reports.service.js';

const Year = new ParseIntPipe();

@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly deeds: Deeds,
  ) {}

  @Get(':year')
  async report(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @ValidQuery(ReportQuery) q: z.infer<typeof ReportQuery>,
  ) {
    const report = await this.reports.report(user, year, q.day);
    if (!report.inProgress && report.dataStart) await this.deeds.did(user, 'year', String(year));
    return report;
  }

  /** The change of net wealth in the year, for a picture to share. */
  @Get(':year/wealth-card')
  wealthCard(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @ValidQuery(WealthCardQuery) q: z.infer<typeof WealthCardQuery>,
  ) {
    return this.reports.wealthCard(user, year, { all: q.all === '1', amounts: q.amounts === '1' }, q.day);
  }

  @Get(':year/csv')
  @Roles(...IMPORTERS)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  csv(
    @CurrentUser() user: User,
    @Param('year', Year) year: number,
    @ValidQuery(CsvQuery) q: z.infer<typeof CsvQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Content-Disposition', `attachment; filename="report-${year}-${q.tab}.csv"`);
    return this.reports.csv(user, year, q.tab, q.day, q.range);
  }
}
