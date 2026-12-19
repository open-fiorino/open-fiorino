import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Level, type Member, type Scope } from '../common/access.js';
import { filter, Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { FxRates } from '../prices/fx.js';
import { DEFAULT_BENCHMARK, majorOf, PriceSync, unitOf } from '../prices/price-sync.service.js';
import { toYahoo } from '../prices/symbols.js';
import { market } from './mix.js';
import {
  type EngineInstrument,
  type EngineOp,
  type EngineResult,
  type Fx,
  fxSplit,
  periods,
  type Point,
  type PriceLevel,
  priceLevel,
  quoteOf,
  valuate,
  type View,
  xirr,
} from './engine.js';

export interface Account {
  id: number;
  name: string;
  number: string;
  currency: string;
  wrapper: 'regular' | 'ike' | 'ikze';
}

export interface AccountView extends Account {
  level: Level;
  canChange: boolean;
}

export interface InstrumentRow extends EngineInstrument {
  symbol: string;
  name: string;
  kind: 'stock' | 'fund' | null;
  yahooSymbol: string | null;
  priceStatus: 'pending' | 'ok' | 'missing' | 'error';
}

export const OP_TYPES = [
  'buy',
  'sell',
  'dividend',
  'tax',
  'fee',
  'interest',
  'deposit',
  'withdrawal',
  'cfd',
  'other',
] as const;

export const OPERATIONS: ListSpec = {
  select: `o.id, o.time, o.type, o.raw_type AS "rawType", o.source, o.quantity, o.price, o.amount, o.comment,
           o.account_id AS "accountId", a.name AS account, a.currency, o.instrument_id AS "instrumentId", i.symbol, i.name`,
  from: `broker_ops o JOIN broker_accounts a ON a.id = o.account_id LEFT JOIN instruments i ON i.id = o.instrument_id`,
  scope: (s) => s.accounts('broker', 'o.account_id'),
  key: 'o.id',
  sort: { time: 'o.time', amount: 'o.amount', symbol: 'i.symbol' },
  defaultSort: '-time',
  search: ['i.symbol', 'i.name', 'o.comment'],
  filters: {
    account: filter.id('o.account_id'),
    instrument: filter.id('o.instrument_id'),
    type: filter.oneOf('o.type', OP_TYPES),
    source: filter.oneOf('o.source', ['xtb', 'manual', 'mcp', 'mail']),
    from: filter.dateFrom('o.time'),
    to: filter.dateTo('o.time'),
  },
};

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const MERGED = ['quantity', 'cost', 'value', 'realized', 'income'] as const;

/** Holdings of the same instrument on many accounts as one. */
function byInstrument(holdings: EngineResult['holdings']) {
  const out = new Map<number, EngineResult['holdings'][number]>();
  for (const h of holdings) {
    const s = out.get(h.instrumentId);
    if (!s) out.set(h.instrumentId, { ...h });
    else for (const k of MERGED) s[k] += h[k];
  }
  return out;
}
const today = () => new Date().toISOString().slice(0, 10);
const STALE_DAYS = 10;

export const pnlOf = (p: Point, mode: 'total' | 'open') =>
  mode === 'open' ? p.value - p.cost : p.value - p.cost + p.realized + p.income;

@Injectable()
export class InvestmentsService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly sync: PriceSync,
    private readonly access: Access,
    private readonly rates: FxRates,
  ) {}

  /** Accounts seen at least by their value. */
  async accounts(m: Member | Scope): Promise<AccountView[]> {
    const scope = await this.scopeOf(m);
    const rows = await this.db.query<Account>(
      'SELECT id, name, number, currency, wrapper FROM broker_accounts WHERE id = ANY($1::bigint[]) ORDER BY id',
      [scope.ids('broker', 'balance')],
    );
    return rows.map((a) => ({
      ...a,
      level: scope.level('broker', a.id),
      canChange: scope.allows('broker', a.id, 'write'),
    }));
  }

  /**
   * Holdings and totals come from accounts seen in full. An account seen by its value only adds its
   * value to the list of accounts, never its holdings or operations.
   */
  async portfolio(m: Member | Scope, accountId?: number) {
    const scope = await this.scopeOf(m);
    const one = scope.whole;
    const pick = (need: 'full' | 'balance') =>
      accountId === undefined
        ? scope.ids('broker', need)
        : one.ids('broker', need).filter((id) => id === accountId);
    const full = pick('full');
    const valueOnly = pick('balance').filter((id) => !full.includes(id));
    const [accounts, data, months, values] = await Promise.all([
      this.accounts(scope),
      this.load(full, {}),
      this.priceIndex(),
      valueOnly.length ? this.load(valueOnly, {}) : undefined,
    ]);
    const { result, instruments, ops } = data;
    const end = result.points.at(-1);
    const quoted = byInstrument(data.run('quote').holdings);

    const holdings = [...byInstrument(result.holdings).values()]
      .map((h) => {
        const i = instruments.get(h.instrumentId)!;
        const profit = h.value - h.cost;
        const q = quoted.get(h.instrumentId)!;
        const currency = quoteOf(i);
        const split = currency && currency !== 'PLN' && h.quantity > 0 ? fxSplit(h, q) : null;
        return {
          instrumentId: h.instrumentId,
          symbol: i.symbol,
          name: i.name,
          currency: i.currency,
          yahooSymbol: i.yahooSymbol,
          priceStatus: i.priceStatus,
          quantity: round(h.quantity, 6),
          avgCost: h.quantity ? round(h.cost / h.quantity) : null,
          price: round(h.price),
          priceDate: h.priceDate,
          priceSource: h.priceSource,
          stale: h.quantity > 0 && Date.parse(today()) - Date.parse(h.priceDate) > STALE_DAYS * 86_400_000,
          cost: round(h.cost),
          value: round(h.value),
          share: end?.value ? round(h.value / end.value, 4) : 0,
          profit: round(profit),
          profitPct: h.cost > 0 ? round(profit / h.cost, 4) : null,
          realized: round(h.realized),
          income: round(h.income),
          total: round(profit + h.realized + h.income),
          quote: currency && {
            currency,
            avgCost: q.quantity ? round(q.cost / q.quantity, 4) : null,
            price: round(q.price, 4),
            value: round(q.value),
            profit: round(q.value - q.cost),
            fromPrice: split && round(split.price),
            fromFx: split && round(profit - round(split.price)),
          },
        };
      })
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'pl'));

    const byAccount = new Map<number, number>();
    for (const h of [...result.holdings, ...(values?.result.holdings ?? [])]) {
      byAccount.set(h.accountId, (byAccount.get(h.accountId) ?? 0) + h.value);
    }
    const other = (type: string) =>
      round(
        ops.filter((o) => o.type === type).reduce((s, o) => s + o.amount * data.fx(o.currency, o.date), 0),
      );

    return {
      accounts: accounts.map((a) => ({ ...a, value: round(byAccount.get(a.id) ?? 0) })),
      holdings,
      totals: end && {
        value: round(end.value),
        cost: round(end.cost),
        open: round(end.value - end.cost),
        realized: round(end.realized),
        income: round(end.income),
        total: round(pnlOf(end, 'total')),
        bought: round(end.bought),
        yearly: this.yearly(data),
        interest: other('interest'),
        cfd: other('cfd'),
        since: result.points[0].date,
      },
      incomplete: result.oversold.map((id) => instruments.get(id)!.symbol),
      inflation: months.length ? { lastMonth: months.at(-1)!.month } : null,
      syncing: this.sync.busy || [...instruments.values()].some((i) => i.priceStatus === 'pending'),
    };
  }

  /**
   * `real`: money moved to the prices of each day; ignored while there is no price index or the money
   * is not in PLN. `currency`: PLN, or the quote currency when every instrument shown shares it. One
   * instrument starts in its quote currency, the portfolio in PLN.
   */
  async series(
    m: Member | Scope,
    accountId?: number,
    instrumentId?: number,
    real = false,
    currency?: string,
  ) {
    const scope = accountId === undefined ? await this.scopeOf(m) : (await this.scopeOf(m)).whole;
    const ids = scope.ids('broker').filter((id) => accountId === undefined || id === accountId);
    const data = await this.load(ids, { instrumentId });
    const { instruments } = data;
    const quotes = new Set([...instruments.values()].map(quoteOf));
    const [only] = quotes;
    const currencies = quotes.size === 1 && only && only !== 'PLN' ? ['PLN', only] : ['PLN'];
    const fallback = instrumentId === undefined ? 'PLN' : currencies.at(-1)!;
    const shown = currency && currencies.includes(currency) ? currency : fallback;
    const months = real && shown === 'PLN' ? await this.priceIndex() : [];
    const level = months.length ? priceLevel(months) : undefined;
    const result = data.run(shown === 'PLN' ? 'PLN' : 'quote', level);
    const p = result.points;
    const story = (mode: 'total' | 'open') =>
      periods(
        p.map((x) => ({ date: x.date, pnl: pnlOf(x, mode) })),
        result.trades,
      ).map((s) => ({ ...s, peak: round(s.peak), end: round(s.end), buysAmount: round(s.buysAmount) }));
    return {
      real: level !== undefined,
      currency: shown,
      currencies,
      dates: p.map((x) => x.date),
      value: p.map((x) => round(x.value)),
      cost: p.map((x) => round(x.cost)),
      realized: p.map((x) => round(x.realized)),
      income: p.map((x) => round(x.income)),
      bought: p.map((x) => round(x.bought)),
      trades: result.trades.map((t) => ({
        date: t.date,
        type: t.type,
        symbol: instruments.get(t.instrumentId)!.symbol,
        quantity: round(t.quantity, 6),
        amount: round(t.amount),
        result: t.result === null ? null : round(t.result),
      })),
      periods: { total: story('total'), open: story('open') },
      market: shown === 'PLN' && !level ? await this.marketLine(scope.householdId, result, p) : null,
    };
  }

  /** The fund the household compares with: its own pick or the default. */
  async benchmark(householdId: number) {
    const row = await this.db.one<{
      id: number;
      symbol: string;
      name: string;
      currency: string | null;
      yahooSymbol: string | null;
      priceStatus: InstrumentRow['priceStatus'];
      picked: boolean;
    }>(
      `SELECT i.id, i.symbol, i.name, i.currency, i.yahoo_symbol AS "yahooSymbol", i.price_status AS "priceStatus",
              p.benchmark_id IS NOT NULL AS picked
       FROM instruments i LEFT JOIN portfolio_plans p ON p.household_id = $1
       WHERE i.id = coalesce(p.benchmark_id, (SELECT id FROM instruments WHERE symbol = $2))`,
      [householdId, DEFAULT_BENCHMARK],
    );
    return row && { ...row, shown: row.yahooSymbol ?? toYahoo(row.symbol) ?? row.symbol };
  }

  /**
   * Result of the same purchases put into the market fund, per point. `values` is null while the fund
   * has no price for the day of the first purchase (or no prices yet).
   */
  private async marketLine(householdId: number, result: EngineResult, points: Point[]) {
    const fund = await this.benchmark(householdId);
    if (!fund || !result.trades.length) return null;
    const currency = fund.currency;
    const [prices, fx] = await Promise.all([
      this.db.query<{ date: string; close: number }>(
        'SELECT date::text, close FROM prices WHERE instrument_id = $1 ORDER BY date',
        [fund.id],
      ),
      this.fx(currency ? [currency] : []),
    ]);
    const line = currency
      ? market(
          result.trades,
          prices,
          (day) => fx(currency, day),
          points.map((x) => x.date),
        )
      : null;
    return { symbol: fund.shown, name: fund.name, values: line && line.map((x) => round(x)) };
  }

  operations(m: Member | Scope, query: ListQuery) {
    return this.lists.page(OPERATIONS, m, query);
  }

  async updateAccount(m: Member, id: number, patch: Partial<Pick<Account, 'name' | 'currency' | 'wrapper'>>) {
    (await this.access.scope(m)).need('broker', id, 'write');
    const row = await this.db.one<Account>(
      `UPDATE broker_accounts SET name = coalesce($2, name), currency = coalesce($3, currency),
              wrapper = coalesce($4, wrapper)
       WHERE id = $1 RETURNING id, name, number, currency, wrapper`,
      [id, patch.name ?? null, patch.currency ?? null, patch.wrapper ?? null],
    );
    void this.sync.run();
    return row;
  }

  /** Points an instrument at another symbol of the price source; null goes back to the automatic one. */
  async setPriceSymbol(m: Member, id: number, yahooSymbol: string | null) {
    const scope = await this.access.scope(m);
    const rows = await this.db.query(
      `UPDATE instruments i SET yahoo_symbol = $3, price_status = 'pending', synced_at = NULL
       WHERE id = $1 AND EXISTS (SELECT 1 FROM broker_ops o WHERE o.instrument_id = i.id AND o.account_id = ANY($2::bigint[]))
       RETURNING id`,
      [id, scope.ids('broker', 'write'), yahooSymbol],
    );
    if (!rows.length) throw new NotFoundException('Nie masz takiego waloru.');
    void this.sync.run();
  }

  private yearly({ result, ops, fx }: Awaited<ReturnType<InvestmentsService['load']>>): number | null {
    const end = result.points.at(-1);
    if (!end) return null;
    const flows = ops
      .filter((o) => o.instrumentId !== null && ['buy', 'sell', 'dividend', 'tax', 'fee'].includes(o.type))
      .map((o) => ({ date: o.date, amount: o.amount * fx(o.currency, o.date) }));
    const r = xirr([...flows, { date: end.date, amount: end.value }]);
    return r === null ? null : round(r, 4);
  }

  private priceIndex() {
    return this.db.query<{ month: string; value: number }>(
      'SELECT month, value FROM price_index ORDER BY month',
    );
  }

  private scopeOf(m: Member | Scope): Promise<Scope> | Scope {
    return 'member' in m ? m : this.access.scope(m);
  }

  /** Operations, instruments and their valuation for the given accounts, computed on demand. */
  async load(
    accountIds: number[],
    f: { instrumentId?: number },
  ): Promise<{
    result: EngineResult;
    run: (view: View, level?: PriceLevel) => EngineResult;
    instruments: Map<number, InstrumentRow>;
    ops: EngineOp[];
    fx: Fx;
  }> {
    const ops = await this.db.query<EngineOp>(
      `SELECT o.id, o.account_id AS "accountId", o.instrument_id AS "instrumentId", o.type, o.time::date AS date,
              o.time, o.quantity, o.price, o.amount, a.currency, o.currency AS "priceCurrency",
              o.fx_rate AS "fxRate", o.fx_source AS "fxSource"
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       WHERE o.account_id = ANY($1::bigint[]) AND ($2::bigint IS NULL OR o.instrument_id = $2)
       ORDER BY o.time, o.id`,
      [accountIds, f.instrumentId ?? null],
    );
    const traded = new Set(ops.filter((o) => o.quantity).map((o) => o.instrumentId!));
    // Dividends of shares never bought here (e.g. a cut export) still need their instrument.
    const ids = [...new Set(ops.map((o) => o.instrumentId).filter((x): x is number => x !== null))];
    const [rows, prices, splits] = await Promise.all([
      this.db.query<InstrumentRow>(
        `SELECT id, symbol, name, kind, currency, yahoo_symbol AS "yahooSymbol", price_status AS "priceStatus"
         FROM instruments WHERE id = ANY($1)`,
        [ids],
      ),
      this.db.query<{ id: number; dates: string[]; closes: number[] }>(
        `SELECT instrument_id AS id, array_agg(date::text ORDER BY date) AS dates, array_agg(close ORDER BY date) AS closes
         FROM prices WHERE instrument_id = ANY($1) GROUP BY 1`,
        [[...traded]],
      ),
      this.db.query<{ id: number; date: string; ratio: number }>(
        'SELECT instrument_id AS id, date, ratio FROM splits WHERE instrument_id = ANY($1) ORDER BY date',
        [ids],
      ),
    ]);
    const instruments = new Map<number, InstrumentRow>();
    for (const r of rows) {
      instruments.set(r.id, {
        ...r,
        priceStatus: traded.has(r.id) ? r.priceStatus : 'ok',
        prices: [],
        splits: splits.filter((s) => s.id === r.id),
      });
    }
    for (const p of prices) {
      instruments.get(p.id)!.prices = p.dates.map((date, i) => ({ date, close: p.closes[i] }));
    }
    const fx = await this.fx([...ops.map((o) => o.currency), ...rows.map((r) => r.currency ?? 'PLN')]);
    const to = today();
    const run = (view: View, level?: PriceLevel) => valuate(ops, instruments, fx, to, level, view);
    let pln: EngineResult | undefined;
    return {
      get result() {
        return (pln ??= run('PLN'));
      },
      run,
      instruments,
      ops,
      fx,
    };
  }

  private async fx(currencies: string[]): Promise<Fx> {
    const rate = await this.rates.load(currencies, true);
    // Rates still on their way: the unit keeps the page alive, `syncing` tells the reader to wait.
    return (currency, date) => rate(currency, date) ?? unitOf(currency);
  }
}
