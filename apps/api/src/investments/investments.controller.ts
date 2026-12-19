import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { InvestmentsService, OPERATIONS } from './investments.service.js';
import { TradeInput, TradesService } from './trades.service.js';

const id = z.coerce.number().int().positive().optional();
const Scope = z.object({ account: id, instrument: id });
const SeriesScope = Scope.extend({
  real: z.enum(['0', '1']).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});
const Search = z.object({ q: z.string().trim().min(2).max(60) });
const wrapper = z.enum(['regular', 'ike', 'ikze']);
const currency = z.enum(['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF']);
const accountName = z.string().trim().min(1, 'Podaj nazwę').max(60);
const AccountPatch = z.object({ name: accountName, wrapper, currency }).partial();
const NewAccount = z.object({
  name: accountName,
  wrapper: wrapper.default('regular'),
  currency: currency.default('PLN'),
});
const PriceSymbol = z.object({
  yahooSymbol: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9.^=-]{1,20}$/, 'Symbol może mieć litery, cyfry i znaki . - ^ =')
    .nullable(),
});
const NewTrades = z
  .object({
    accountId: z.number().int().positive().optional(),
    /** Created together with the first operations, so a refused batch leaves no empty account behind. */
    newAccount: NewAccount.optional(),
    items: z.array(TradeInput).min(1).max(200),
    allowDuplicates: z.boolean().default(false),
  })
  .refine((b) => !b.accountId !== !b.newAccount, { message: 'Wybierz rachunek', path: ['account'] });

@Controller('investments')
export class InvestmentsController {
  constructor(
    private readonly investments: InvestmentsService,
    private readonly trades: TradesService,
  ) {}

  @Get('portfolio')
  portfolio(@CurrentUser() user: User, @ValidQuery(Scope) q: z.infer<typeof Scope>) {
    return this.investments.portfolio(user, q.account);
  }

  @Get('series')
  series(@CurrentUser() user: User, @ValidQuery(SeriesScope) q: z.infer<typeof SeriesScope>) {
    return this.investments.series(user, q.account, q.instrument, q.real === '1', q.currency);
  }

  @Get('operations')
  operations(@CurrentUser() user: User, @ListParams(OPERATIONS) query: ListQuery) {
    return this.investments.operations(user, query);
  }

  @Post('operations')
  add(@CurrentUser() user: User, @ValidBody(NewTrades) b: z.infer<typeof NewTrades>) {
    return this.trades.add(user, b.accountId ?? b.newAccount!, b.items, {
      source: 'manual',
      allowDuplicates: b.allowDuplicates,
    });
  }

  @Delete('operations/:id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) opId: number) {
    return this.trades.remove(user, opId);
  }

  @Get('search')
  search(@ValidQuery(Search) q: z.infer<typeof Search>) {
    return this.trades.search(q.q);
  }

  @Post('accounts')
  createAccount(@CurrentUser() user: User, @ValidBody(NewAccount) b: z.infer<typeof NewAccount>) {
    return this.trades.createAccount(user, b.name, b.wrapper, b.currency);
  }

  @Patch('accounts/:id')
  account(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) accountId: number,
    @ValidBody(AccountPatch) b: z.infer<typeof AccountPatch>,
  ) {
    return this.investments.updateAccount(user, accountId, b);
  }

  @Patch('instruments/:id')
  @HttpCode(204)
  instrument(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidBody(PriceSymbol) b: z.infer<typeof PriceSymbol>,
  ) {
    return this.investments.setPriceSymbol(user, instrumentId, b.yahooSymbol);
  }
}
