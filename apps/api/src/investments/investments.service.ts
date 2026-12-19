import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Level, type Member, type Need, type Scope, Writes } from '../common/access.js';
import { filter, Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { FxRates } from '../prices/fx.js';
import { unitOf } from '../prices/currency.js';
import { DEFAULT_BENCHMARK, PriceSync } from '../prices/price-sync.service.js';
import { toYahoo } from '../prices/symbols.js';
import { ACCOUNT_TYPES, type AccountType, brokerLabel, type BrokerId } from './brokers.js';
import { bondInfo, bondOps, bondPrices, parseBondSymbol } from './bonds.js';
import { indexOn, market } from './mix.js';
import {
  type EngineInstrument,
  type EngineOp,
  type EngineResult,
  type Fx,
  fxSplit,
  lastSession,
  ownMoney,
  periods,
  type Point,
  type PriceLevel,
  priceLevel,
  quoteOf,
  valuate,
  type View,
  xirr,
  type Trade,
} from './engine.js';
import { DAY_MS, today } from '../common/dates.js';
import { round } from '../common/money.js';

export interface Account {
  id: number;
  name: string;
  number: string;
  currency: string;
  wrapper: AccountType;
  broker: BrokerId;
  /** Typed in for the broker "Inny". */
  brokerName: string | null;
}

export interface AccountView extends Account {
  brokerLabel: string;
  level: Level;
  canChange: boolean;
}

/** Which accounts a view covers: one account, all of one type, or all. */
export interface AccountPick {
  account?: number;
  type?: AccountType;
}

const ACCOUNT_COLUMNS = 'id, name, number, currency, wrapper, broker, broker_name AS "brokerName"';

export interface InstrumentRow extends EngineInstrument {
  symbol: string;
  name: string;
  kind: 'stock' | 'fund' | 'bond' | null;
  yahooSymbol: string | null;
  priceStatus: 'pending' | 'ok' | 'missing' | 'error';
}

const OP_TYPES = [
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
  'value',
] as const;

export const OPERATION_COLUMNS = `o.id, o.time, o.type, o.raw_type AS "rawType", o.source, o.adapter, o.quantity, o.price, o.amount, o.comment,
           o.account_id AS "accountId", a.name AS account, a.currency, o.instrument_id AS "instrumentId", i.symbol, i.name`;
export const OPERATION_TABLES = `broker_ops o JOIN broker_accounts a ON a.id = o.account_id
  LEFT JOIN instruments i ON i.id = o.instrument_id`;

export const OPERATIONS: ListSpec = {
  select: OPERATION_COLUMNS,
  from: OPERATION_TABLES,
  scope: (s) => s.accounts('broker', 'o.account_id'),
  key: 'o.id',
  sort: { time: 'o.time', amount: 'o.amount', symbol: 'i.symbol' },
  defaultSort: '-time',
  search: ['i.symbol', 'i.name', 'o.comment'],
  filters: {
    account: filter.id('o.account_id'),
    accountType: filter.oneOf('a.wrapper', ACCOUNT_TYPES),
    instrument: filter.id('o.instrument_id'),
    type: filter.oneOf('o.type', OP_TYPES),
    source: filter.oneOf('o.source', ['file', 'manual', 'mcp', 'mail']),
    from: filter.dateFrom('o.time'),
    to: filter.dateTo('o.time'),
  },
};

const MERGED = ['quantity', 'cost', 'value', 'realized', 'income'] as const;

/** Holdings of the same instrument on many accounts as one. */
export function byInstrument(holdings: EngineResult['holdings']) {
  const out = new Map<number, EngineResult['holdings'][number]>();
  for (const h of holdings) {
    const s = out.get(h.instrumentId);
    if (!s) out.set(h.instrumentId, { ...h });
    else {
      for (const k of MERGED) s[k] += h[k];
      s.lots = [...s.lots, ...h.lots].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    }
  }
  return out;
}
const STALE_DAYS = 10;

export const pnlOf = (p: Point, mode: 'total' | 'open') =>
  mode === 'open' ? p.value - p.cost : p.value - p.cost + p.realized + p.income;

/** Names of shares whose first quote is later than the first trade: until then their value is an estimate. */
function unquoted(ops: EngineOp[], instruments: Map<number, InstrumentRow>): string[] {
  const names = new Set<string>();
  for (const o of ops) {
    if (o.type !== 'buy' || o.instrumentId === null) continue;
    const i = instruments.get(o.instrumentId)!;
    if (i.priceStatus === 'pending') continue;
    const first = i.prices[0]?.date;
    if (!first || Date.parse(first) - Date.parse(o.date) > STALE_DAYS * 86_400_000) names.add(i.name);
  }
  return [...names];
}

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
      `SELECT ${ACCOUNT_COLUMNS} FROM broker_accounts WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [scope.ids('broker', 'balance')],
    );
    return rows.map((a) => ({
      ...a,
      brokerLabel: brokerLabel(a.broker, a.brokerName),
      level: scope.level('broker', a.id),
      canChange: scope.allows('broker', a.id, 'write'),
    }));
  }

  /**
   * Holdings and totals come from accounts seen in full. An account seen by its value only adds its
   * value to the list of accounts, never its holdings or operations.
   */
  async portfolio(m: Member | Scope, chosen: AccountPick = {}) {
    const scope = await this.scopeOf(m);
    const accounts = await this.accounts(scope);
    const pick = (need: 'full' | 'balance') => this.pick(scope, accounts, chosen, need);
    const full = pick('full');
    const valueOnly = pick('balance').filter((id) => !full.includes(id));
    const [data, months, values] = await Promise.all([
      this.load(full, {}),
      this.priceIndex(),
      valueOnly.length ? this.load(valueOnly, {}) : undefined,
    ]);
    const { result, instruments, ops } = data;
    const end = result.points.at(-1);
    const own = ownMoney(result.points);
    const quoted = byInstrument(data.run('quote').holdings);

    const changeable = new Set(
      ops.filter((o) => scope.allows('broker', o.accountId, 'write')).map((o) => o.instrumentId),
    );
    const holdings = [...byInstrument(result.holdings).values()]
      .map((h) => {
        const i = instruments.get(h.instrumentId)!;
        const profit = h.value - h.cost;
        const q = quoted.get(h.instrumentId)!;
        const currency = quoteOf(i);
        const stale = h.quantity > 0 && Date.parse(today()) - Date.parse(h.priceDate) > STALE_DAYS * DAY_MS;
        const session = stale || h.priceSource === 'traded' ? null : lastSession(h, i, data.fx);
        const split = currency && currency !== 'PLN' && h.quantity > 0 ? fxSplit(h, q) : null;
        return {
          instrumentId: h.instrumentId,
          symbol: i.symbol,
          name: i.name,
          currency: i.currency,
          bond: i.kind === 'bond' ? bondInfo(i.symbol, today()) : null,
          yahooSymbol: i.yahooSymbol,
          priceStatus: i.priceStatus,
          quantity: round(h.quantity, 6),
          avgCost: h.quantity ? round(h.cost / h.quantity) : null,
          price: round(h.price),
          priceDate: h.priceDate,
          priceSource: h.priceSource,
          canChange: changeable.has(h.instrumentId),
          stale,
          day: session && {
            date: session.date,
            change: round(session.change),
            pct: session.before > 0 ? round(session.change / session.before, 4) : null,
          },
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

    const moved = holdings.filter((h) => h.day);
    const dayChange = moved.reduce((s, h) => s + h.day!.change, 0);
    const dayBefore = moved.reduce((s, h) => s + h.value - h.day!.change, 0);
    const byAccount = new Map<number, number>();
    const snapshots = [...result.snapshots, ...(values?.result.snapshots ?? [])];
    for (const h of [...result.holdings, ...(values?.result.holdings ?? []), ...snapshots]) {
      byAccount.set(h.accountId, (byAccount.get(h.accountId) ?? 0) + h.value);
    }
    const stated = new Map(snapshots.map((s) => [s.accountId, s]));
    const other = (type: string) =>
      round(
        ops
          .filter((o) => o.type === type && o.instrumentId === null)
          .reduce((s, o) => s + o.amount * data.fx(o.currency, o.date), 0),
      );

    return {
      accounts: accounts.map((a) => {
        const s = stated.get(a.id);
        return {
          ...a,
          value: round(byAccount.get(a.id) ?? 0),
          stated: s ? { date: s.date, since: s.firstDate, change: round(s.value - s.first) } : null,
        };
      }),
      holdings,
      totals: end && {
        value: round(end.value),
        cost: round(end.cost),
        open: round(end.value - end.cost),
        realized: round(end.realized),
        income: round(end.income),
        total: round(pnlOf(end, 'total')),
        bought: round(end.bought),
        /** Own money put in and the result against it. */
        own: round(own),
        share: own > 0 ? round(pnlOf(end, 'total') / own, 4) : null,
        yearly: this.yearly(data),
        interest: other('interest'),
        cfd: other('cfd'),
        since: result.points[0].date,
        /** The last session of every share together; null while there is nothing to compare. */
        day: moved.length
          ? {
              date: moved.reduce((d, h) => (h.day!.date > d ? h.day!.date : d), ''),
              change: round(dayChange),
              pct: dayBefore > 0 ? round(dayChange / dayBefore, 4) : null,
            }
          : null,
      },
      incomplete: result.oversold.map((id) => instruments.get(id)!.symbol),
      inflation: months.length ? { lastMonth: months.at(-1)!.month } : null,
      syncing: this.sync.busy || [...instruments.values()].some((i) => i.priceStatus === 'pending'),
    };
  }

  /**
   * Finished sales, newest first: what was sold, what it had cost (FIFO within an account) and the result.
   * Also of instruments still held. Without a year: all of them.
   */
  async sales(m: Member | Scope, chosen: AccountPick & { instrument?: number; year?: number } = {}) {
    const scope = await this.scopeOf(m);
    const accounts = await this.accounts(scope);
    const data = await this.load(this.pick(scope, accounts, chosen, 'full'), {
      instrumentId: chosen.instrument,
    });
    const quoted = new Map(data.run('quote').trades.map((t) => [t.id, t]));
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const all = data.result.trades.filter((t) => t.sold !== null).reverse();
    const shown = all.filter((t) => chosen.year === undefined || Number(t.date.slice(0, 4)) === chosen.year);
    const items = shown.map((t) => {
      const i = data.instruments.get(t.instrumentId)!;
      const q = quoted.get(t.id)!;
      const currency = quoteOf(i);
      const { cost, from, to } = t.sold!;
      return {
        id: t.id,
        instrumentId: t.instrumentId,
        symbol: i.symbol,
        name: i.name,
        account: names.get(t.accountId)!,
        date: t.date,
        boughtFrom: from,
        boughtTo: to,
        quantity: round(t.quantity, 6),
        cost: round(cost),
        amount: round(t.amount),
        result: round(t.result!),
        resultPct: cost > 0 ? round(t.result! / cost, 4) : null,
        quote:
          currency && currency !== 'PLN'
            ? { currency, cost: round(q.sold!.cost), amount: round(q.amount), result: round(q.result!) }
            : null,
      };
    });
    const sum = (of: (t: Trade) => number) => round(shown.reduce((s, t) => s + of(t), 0));
    return {
      years: [...new Set(all.map((t) => Number(t.date.slice(0, 4))))],
      items,
      totals: {
        cost: sum((t) => t.sold!.cost),
        amount: sum((t) => t.amount),
        result: sum((t) => t.result!),
      },
    };
  }

  /**
   * `real`: money moved to the prices of each day; ignored while there is no price index or the money
   * is not in PLN. `currency`: PLN, or the quote currency when every instrument shown shares it. One
   * instrument starts in its quote currency, the portfolio in PLN.
   */
  async series(
    m: Member | Scope,
    chosen: AccountPick = {},
    instrumentId?: number,
    real = false,
    currency?: string,
  ) {
    const all = await this.scopeOf(m);
    const scope = chosen.account === undefined ? all : all.whole;
    const ids = this.pick(scope, await this.accounts(all), chosen, 'full');
    const data = await this.load(ids, { instrumentId });
    const { instruments } = data;
    const quotes = new Set([...instruments.values()].map(quoteOf));
    const [only] = quotes;
    const stated = data.ops.some((o) => o.type === 'value');
    const currencies = quotes.size === 1 && only && only !== 'PLN' && !stated ? ['PLN', only] : ['PLN'];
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
      stated: p.map((x) => round(x.stated)),
      /** Price level of each day; null when the money is not moved for inflation. */
      level: level ? p.map((x) => level(x.date)) : null,
      trades: result.trades.map((t) => ({
        date: t.date,
        type: t.type,
        symbol: instruments.get(t.instrumentId)!.symbol,
        quantity: round(t.quantity, 6),
        amount: round(t.amount),
        result: t.result === null ? null : round(t.result),
      })),
      periods: { total: story('total'), open: story('open') },
      estimated: unquoted(data.ops, instruments),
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
   * The market fund: its price in PLN on every day, null before its first quote, and the result of the same
   * purchases put into it. `values` is null while it has no price for the day of the first purchase.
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
    const index = currency
      ? indexOn(
          prices,
          (day) => fx(currency, day),
          points.map((x) => x.date),
        )
      : null;
    return { symbol: fund.shown, name: fund.name, values: line && line.map((x) => round(x)), index };
  }

  async operations(m: Member | Scope, query: ListQuery) {
    const scope = await this.scopeOf(m);
    const page = await this.lists.page<{ id: number; type: string; accountId: number }>(
      OPERATIONS,
      scope,
      query,
    );
    return {
      ...page,
      items: page.items.map((o) => ({ ...o, canChange: scope.allows('broker', o.accountId, 'write') })),
    };
  }

  @Writes()
  async updateAccount(
    m: Member,
    id: number,
    patch: Partial<Pick<Account, 'name' | 'currency' | 'wrapper' | 'broker' | 'brokerName'>>,
  ) {
    (await this.access.scope(m)).need('broker', id, 'write');
    const row = await this.db.one<Account>(
      `UPDATE broker_accounts SET name = coalesce($2, name), currency = coalesce($3, currency),
              wrapper = coalesce($4, wrapper), broker = coalesce($5, broker),
              broker_name = CASE WHEN coalesce($5, broker) = 'other' THEN coalesce($6, broker_name) END
       WHERE id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
      [
        id,
        patch.name ?? null,
        patch.currency ?? null,
        patch.wrapper ?? null,
        patch.broker ?? null,
        patch.brokerName ?? null,
      ],
    );
    void this.sync.run();
    return row;
  }

  /** Points an instrument at another symbol of the price source; null goes back to the automatic one. */
  @Writes()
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
    const held = end.value - result.snapshots.reduce((s, x) => s + x.value, 0);
    const flows = ops
      .filter(
        (o) =>
          o.instrumentId !== null && ['buy', 'sell', 'dividend', 'tax', 'fee', 'interest'].includes(o.type),
      )
      .map((o) => ({ date: o.date, amount: o.amount * fx(o.currency, o.date) }));
    const r = xirr([...flows, { date: end.date, amount: held }]);
    return r === null ? null : round(r, 4);
  }

  private priceIndex() {
    return this.db.query<{ month: string; value: number }>(
      'SELECT month, value FROM price_index ORDER BY month',
    );
  }

  /** Ids of the picked accounts seen at least at `need`; one account is looked up in the whole household. */
  pick(scope: Scope, accounts: Account[], chosen: AccountPick, need: Need = 'full'): number[] {
    const ids =
      chosen.account === undefined
        ? scope.ids('broker', need)
        : scope.whole.ids('broker', need).filter((id) => id === chosen.account);
    if (!chosen.type) return ids;
    const typed = new Set(accounts.filter((a) => a.wrapper === chosen.type).map((a) => a.id));
    return ids.filter((id) => typed.has(id));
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
    let nextId = -1;
    for (const i of instruments.values()) {
      const bond = i.kind === 'bond' ? parseBondSymbol(i.symbol) : null;
      if (!bond) continue;
      i.currency = 'PLN';
      i.priceStatus = 'ok';
      i.prices = bondPrices(bond.series, bond.purchase, to);
      const paid = bondOps(ops, i.id, bond, to, nextId);
      nextId -= paid.length;
      ops.push(...paid);
    }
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
