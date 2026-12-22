import {
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { Once } from '../common/once.js';
import { today } from '../common/dates.js';
import { day, month, ValidBody, ValidQuery } from '../common/zod.js';
import { EVERYONE, Roles } from '../common/access.js';
import { AlertsService } from './alerts.service.js';
import { accountTypeName, ACCOUNT_TYPES, BROKER_IDS, BROKERS } from './brokers.js';
import { DividendsService } from './dividends.service.js';
import { GoalService } from './goal.service.js';
import { InvestmentsService, MONEY, OPERATIONS } from './investments.service.js';
import { ASSET_CLASSES, REGIONS } from './mix.js';
import { MixService } from './mix.service.js';
import { PayoutsQuery, PayoutsService } from './payouts.service.js';
import { PositionsService } from './positions.service.js';
import { ShareService } from './share.service.js';
import { TypedPrices } from './typed-prices.service.js';
import { TradeInput, TradesService } from './trades.service.js';
import { problem, says } from '../i18n/texts.js';

const id = z.coerce.number().int().positive().optional();
const accountType = z.enum(ACCOUNT_TYPES);
const money = z.enum(MONEY).optional();
const Scope = z.object({ account: id, instrument: id, type: accountType.optional(), money });
const Shown = z.object({ money });
const CardScope = z.object({ all: z.enum(['0', '1']).optional(), type: accountType.optional() });
const SeriesCard = CardScope.extend({ since: day.optional(), amounts: z.enum(['0', '1']).optional() });
const YearCard = CardScope.extend({
  year: z.string().regex(/^\d{4}$/),
  money,
  amounts: z.enum(['0', '1']).optional(),
});
const PurchaseCard = z.object({ money, amounts: z.enum(['0', '1']).optional() });
const SalesScope = Scope.extend({ year: z.coerce.number().int().min(1990).max(2100).optional() });
const SeriesScope = Scope.extend({
  real: z.enum(['0', '1']).optional(),
});
const Search = z.object({ q: z.string().trim().min(2).max(60) });
const currency = z.enum(['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF']);
const accountName = z.string().trim().min(1, says('common.giveName')).max(60);
const broker = z.enum(BROKER_IDS);
const brokerName = z.string().trim().max(60).nullable();
const AccountPatch = z
  .object({ name: accountName, wrapper: accountType, currency, broker, brokerName })
  .partial();
export const NewAccount = z.object({
  name: accountName,
  broker: broker.default('other'),
  brokerName: brokerName.optional(),
  wrapper: accountType.default('regular'),
  currency: currency.default('PLN'),
});
const PriceSymbol = z.object({
  priceSymbol: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9.^=-]{1,20}$/, says('investments.symbolCharacters'))
    .nullable(),
});
/** In the major unit of the currency of the share, so pounds and not pence. */
const TypedPrice = z.object({
  date: day,
  price: z.number(says('investments.givePrice')).positive(says('investments.givePrice')).max(1e9),
});
const YearScope = z.object({
  account: id,
  type: accountType.optional(),
  money,
  year: z.coerce.number().int().min(1990).max(2100).optional(),
});
const share = z
  .number()
  .int(says('investments.wholePercent'))
  .min(0, says('investments.percentRange'))
  .max(100, says('investments.percentRange'));
const Plan = z
  .object({ stock: share, fund: share, bond: share, cash: share })
  .refine((p) => p.stock + p.fund + p.bond + p.cash === 100, {
    ...says('investments.sharesSum'),
    path: ['stock'],
  });
const NewGoal = z.object({
  amount: z
    .number(says('common.giveAmount'))
    .min(0.01, says('investments.amountAboveZero'))
    .max(999_999_999_999, says('common.amountTooLarge')),
  month: month.refine((x) => x > today().slice(0, 7), says('investments.goalInFuture')),
  monthly: z
    .number()
    .min(0, says('common.amountNegative'))
    .max(999_999_999, says('common.amountTooLarge'))
    .nullable(),
  yearly: z.number().min(0).max(30).default(0),
});
const SkippedDividend = z.object({
  accountId: z.number().int().positive(),
  instrumentId: z.number().int().positive(),
  date: day,
});
const NewAlert = z.object({
  direction: z.enum(['above', 'below']),
  price: z
    .number(says('common.giveAmount'))
    .min(0.0001, says('investments.priceAboveZero'))
    .max(99_999_999, says('common.amountTooLarge')),
});
const Benchmark = z.object({ priceSymbol: PriceSymbol.shape.priceSymbol });
const Note = z.object({
  assetClass: z.enum(ASSET_CLASSES.filter((c) => c !== 'cash') as ['stock', 'fund', 'bond']).nullable(),
  region: z.enum(REGIONS).nullable(),
});
const NewTrades = z
  .object({
    accountId: z.number().int().positive().optional(),
    /** Created together with the first operations, so a refused batch leaves no empty account behind. */
    newAccount: NewAccount.optional(),
    items: z.array(TradeInput).min(1).max(200),
    allowDuplicates: z.boolean().default(false),
  })
  .refine((b) => !b.accountId !== !b.newAccount, { ...says('investments.pickAccount'), path: ['account'] });

@Controller('investments')
export class InvestmentsController {
  constructor(
    private readonly investments: InvestmentsService,
    private readonly trades: TradesService,
    private readonly mixes: MixService,
    private readonly positions: PositionsService,
    private readonly payouts: PayoutsService,
    private readonly goals: GoalService,
    private readonly alerts: AlertsService,
    private readonly dividends: DividendsService,
    private readonly typed: TypedPrices,
    private readonly shares: ShareService,
  ) {}

  @Get('mix')
  mix(@CurrentUser() user: User, @ValidQuery(Scope) q: z.infer<typeof Scope>) {
    return this.mixes.mix(user, q);
  }

  @Get('mix/card')
  mixCard(@CurrentUser() user: User, @ValidQuery(CardScope) q: z.infer<typeof CardScope>) {
    return this.mixes.card(user, { all: q.all === '1', type: q.type });
  }

  @Put('plan')
  @HttpCode(204)
  plan(@CurrentUser() user: User, @ValidBody(Plan) b: z.infer<typeof Plan>) {
    return this.mixes.setPlan(user, b);
  }

  @Delete('plan')
  @HttpCode(204)
  clearPlan(@CurrentUser() user: User) {
    return this.mixes.setPlan(user, null);
  }

  /** The home's goal and whether it will be reached at the present pace. */
  @Get('goal')
  goal(@CurrentUser() user: User) {
    return this.goals.get(user);
  }

  @Put('goal')
  @HttpCode(204)
  setGoal(@CurrentUser() user: User, @ValidBody(NewGoal) b: z.infer<typeof NewGoal>) {
    return this.goals.set(user, b);
  }

  @Delete('goal')
  @HttpCode(204)
  clearGoal(@CurrentUser() user: User) {
    return this.goals.set(user, null);
  }

  @Put('benchmark')
  @HttpCode(204)
  benchmark(@CurrentUser() user: User, @ValidBody(Benchmark) b: z.infer<typeof Benchmark>) {
    return this.mixes.setBenchmark(user, b.priceSymbol);
  }

  /** Prices the person waits for. They are theirs alone, so every role has its own. */
  @Get('instruments/:id/alerts')
  priceAlerts(@CurrentUser() user: User, @Param('id', ParseIntPipe) instrumentId: number) {
    return this.alerts.list(user, instrumentId);
  }

  @Post('instruments/:id/alerts')
  @Once()
  @Roles(...EVERYONE)
  addAlert(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidBody(NewAlert) b: z.infer<typeof NewAlert>,
  ) {
    return this.alerts.create(user, instrumentId, b);
  }

  @Delete('alerts/:id')
  @Roles(...EVERYONE)
  @HttpCode(204)
  removeAlert(@CurrentUser() user: User, @Param('id', ParseIntPipe) alertId: number) {
    return this.alerts.remove(user, alertId);
  }

  @Put('instruments/:id/note')
  @HttpCode(204)
  note(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidBody(Note) b: z.infer<typeof Note>,
  ) {
    return this.mixes.setNote(user, instrumentId, b);
  }

  /** Dividends and interest. */
  /** Dividends of the held shares: missing from the history, and an estimate of the next 12 months. */
  @Get('dividends')
  dividendsOverview(@CurrentUser() user: User, @ValidQuery(Scope) q: z.infer<typeof Scope>) {
    return this.dividends.overview(user, q);
  }

  @Post('dividends/skip')
  @HttpCode(204)
  skipDividend(@CurrentUser() user: User, @ValidBody(SkippedDividend) b: z.infer<typeof SkippedDividend>) {
    return this.dividends.skip(user, b);
  }

  @Get('income')
  income(@CurrentUser() user: User, @ValidQuery(PayoutsQuery) q: PayoutsQuery) {
    return this.payouts.list(user, q);
  }

  @Get('income/year')
  incomeYear(@CurrentUser() user: User, @ValidQuery(YearScope) q: z.infer<typeof YearScope>) {
    return this.payouts.year(user, q.year, q);
  }

  @Get('costs')
  costs(@CurrentUser() user: User, @ValidQuery(YearScope) q: z.infer<typeof YearScope>) {
    return this.payouts.costs(user, q.year, q);
  }

  @Get('sales')
  sales(@CurrentUser() user: User, @ValidQuery(SalesScope) q: z.infer<typeof SalesScope>) {
    return this.investments.sales(user, q);
  }

  @Get('portfolio')
  portfolio(@CurrentUser() user: User, @ValidQuery(Scope) q: z.infer<typeof Scope>) {
    return this.investments.portfolio(user, q);
  }

  @Get('series')
  series(@CurrentUser() user: User, @ValidQuery(SeriesScope) q: z.infer<typeof SeriesScope>) {
    return this.investments.series(user, q, q.instrument, q.real === '1');
  }

  /** How the portfolio went, for a picture to share. */
  @Get('series/card')
  seriesCard(@CurrentUser() user: User, @ValidQuery(SeriesCard) q: z.infer<typeof SeriesCard>) {
    return this.shares.portfolio(user, {
      all: q.all === '1',
      type: q.type,
      since: q.since,
      amounts: q.amounts === '1',
    });
  }

  /** One year of the portfolio, for a picture to share. */
  @Get('series/year-card')
  yearCard(@CurrentUser() user: User, @ValidQuery(YearCard) q: z.infer<typeof YearCard>) {
    return this.shares.year(user, {
      year: q.year,
      all: q.all === '1',
      type: q.type,
      money: q.money,
      amounts: q.amounts === '1',
    });
  }

  @Get('operations')
  operations(@CurrentUser() user: User, @ListParams(OPERATIONS) query: ListQuery) {
    return this.positions.operations(user, query);
  }

  /** One operation with what became of it. */
  @Get('operations/:id')
  operation(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) opId: number,
    @ValidQuery(Shown) q: z.infer<typeof Shown>,
  ) {
    return this.positions.operation(user, opId, q.money);
  }

  /** One purchase for a picture to share. */
  @Get('operations/:id/card')
  purchaseCard(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) opId: number,
    @ValidQuery(PurchaseCard) q: z.infer<typeof PurchaseCard>,
  ) {
    return this.positions.purchaseCard(user, opId, { amounts: q.amounts === '1', money: q.money });
  }

  /** One share: its quotes, what each purchase still held is worth and what it paid. */
  @Get('instruments/:id')
  position(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidQuery(Scope) q: z.infer<typeof Scope>,
  ) {
    return this.positions.instrument(user, instrumentId, q);
  }

  @Post('operations')
  @Once()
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

  /** The brokers and account types to choose from, so the screens hold no list of their own. */
  @Get('brokers')
  brokers() {
    return {
      brokers: BROKERS.map(({ id, name, types }) => ({ id, name, types })),
      types: ACCOUNT_TYPES.map((value) => ({ value, label: accountTypeName(value) })),
    };
  }

  @Get('search')
  search(@ValidQuery(Search) q: z.infer<typeof Search>) {
    return this.trades.search(q.q);
  }

  @Post('accounts')
  @Once()
  createAccount(@CurrentUser() user: User, @ValidBody(NewAccount) b: z.infer<typeof NewAccount>) {
    return this.trades.createAccount(user, b);
  }

  /** What goes with the account and what loses its link, to say it before. */
  @Get('accounts/:id/removal')
  accountRemoval(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.investments.accountRemoval(user, id);
  }

  @Delete('accounts/:id')
  @HttpCode(204)
  removeAccount(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.investments.removeAccount(user, id);
  }

  @Post('accounts/:id/restore')
  @HttpCode(204)
  restoreAccount(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.investments.restoreAccount(user, id);
  }

  @Patch('accounts/:id')
  account(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) accountId: number,
    @ValidBody(AccountPatch) b: z.infer<typeof AccountPatch>,
  ) {
    return this.investments.updateAccount(user, accountId, b);
  }

  /** Prices the home typed in for one share. */
  @Get('instruments/:id/prices')
  typedPrices(@CurrentUser() user: User, @Param('id', ParseIntPipe) instrumentId: number) {
    return this.typed.list(user, instrumentId);
  }

  @Put('instruments/:id/prices')
  @HttpCode(204)
  setTypedPrice(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidBody(TypedPrice) b: z.infer<typeof TypedPrice>,
  ) {
    return this.typed.set(user, instrumentId, b.date, b.price);
  }

  @Delete('instruments/:id/prices/:date')
  @HttpCode(204)
  removeTypedPrice(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @Param('date') date: string,
  ) {
    const known = day.safeParse(date);
    if (!known.success) throw new NotFoundException(problem('investments.noAsset'));
    return this.typed.remove(user, instrumentId, known.data);
  }

  @Patch('instruments/:id')
  @HttpCode(204)
  instrument(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) instrumentId: number,
    @ValidBody(PriceSymbol) b: z.infer<typeof PriceSymbol>,
  ) {
    return this.investments.setPriceSymbol(user, instrumentId, b.priceSymbol);
  }
}
