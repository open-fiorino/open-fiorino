import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Level, type Member, type Need, type Scope, Writes } from '../common/access.js';
import { filter, Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { brokerRemoval, removeKept, restoreKept } from '../common/removal.js';
import { Db } from '../db/db.service.js';
import { FxRates } from '../prices/fx.js';
import { majorOf, majorSql, unitSql, unitOf } from '../prices/currency.js';
import { DEFAULT_BENCHMARK, PriceSync } from '../prices/price-sync.service.js';
import { nominalOf } from '../prices/catalyst.js';
import { sharesSince } from '../prices/merge.js';
import { PriceSource, type QuotedBy } from '../prices/source.js';
import { ACCOUNT_TYPES, type AccountType, brokerLabel, type BrokerId } from './brokers.js';
import { moneyLines } from './paid-in.js';
import { bondInfo, bondOps, bondPrices, parseBondSymbol } from './bonds.js';
import { freeCash, indexOn, market, shares } from './mix.js';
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
import { addDays, DAY_MS, today } from '../common/dates.js';
import { round } from '../common/money.js';
import { problem } from '../i18n/texts.js';

export interface Account {
  id: number;
  name: string;
  number: string;
  currency: string;
  wrapper: AccountType;
  broker: BrokerId;
  /** Typed in for the broker "Inny". */
  brokerName: string | null;
  /** False: nobody picked its kind yet, the app only took it for a regular one. */
  kindConfirmed: boolean;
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
  /** What the amounts are shown in; without it zloty. */
  money?: Money;
}

/** `original`: each share in the currency it is quoted in, sums in zloty. */
export const MONEY = ['original', 'PLN', 'USD', 'EUR'] as const;
export type Money = (typeof MONEY)[number];

const ACCOUNT_COLUMNS =
  'id, name, number, currency, wrapper, kind_confirmed AS "kindConfirmed", broker, broker_name AS "brokerName"';

export interface InstrumentRow extends EngineInstrument {
  symbol: string;
  name: string;
  kind: 'stock' | 'fund' | 'bond' | null;
  priceSymbol: string | null;
  priceStatus: 'pending' | 'ok' | 'missing' | 'error' | 'plan' | 'waiting' | 'off';
  /** The source its stored quotes came from. */
  quotedBy: QuotedBy | null;
  /** Whose quotes, splits and dividends it takes; itself unless the home picked another one. */
  sourceId: number;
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
export type OpType = (typeof OP_TYPES)[number];

/** A listed bond paid back: a sale in the books, but nobody sold it. Needs `broker_ops o` and `instruments i`. */
export const REDEMPTION = `(o.type = 'sell' AND coalesce(i.kind = 'bond', false) AND coalesce(o.raw_type, '') ILIKE 'wykup%')`;

export const OPERATION_COLUMNS = `o.id, o.time, o.type, o.raw_type AS "rawType", o.source, o.adapter, o.quantity, o.price, o.amount, o.comment,
           o.account_id AS "accountId", a.name AS account, a.currency, o.currency AS "priceCurrency", o.instrument_id AS "instrumentId", i.symbol, i.name,
           ${REDEMPTION} AS redemption`;
export const OPERATION_TABLES = `broker_ops o JOIN broker_accounts a ON a.id = o.account_id
  LEFT JOIN LATERAL instrument_of(a.household_id, o.instrument_id) i ON true`;

/** Zloty for one unit of `currency` on the day of the operation, so amounts of many currencies compare. */
const inPln = (currency: string) => `(SELECT CASE c.code WHEN 'PLN' THEN 1 ELSE (
    SELECT f.rate FROM fx_rates f WHERE f.currency = c.code AND f.date <= o.time::date
    ORDER BY f.date DESC LIMIT 1) END * ${unitSql(currency)}
  FROM (SELECT ${majorSql(currency)} AS code) c)`;

/** What the engine counted for a trade; joined to the list, so it can be sorted by it. */
export type Made = { id: number; result: number; pct: number | null };
const madeRows = (made: Made[]) =>
  [
    '(0::bigint, NULL::float8, NULL::float8)',
    ...made.map(
      (m) => `(${[m.id, m.result, m.pct].map((x) => (x === null ? 'NULL' : Number(x))).join(', ')})`,
    ),
  ].join(', ');
const operationTables = (made: Made[]) =>
  `${OPERATION_TABLES} LEFT JOIN (VALUES ${madeRows(made)}) made(id, result, pct) ON made.id = o.id`;

export const OPERATIONS: ListSpec = {
  select: OPERATION_COLUMNS,
  from: operationTables([]),
  scope: (s) => s.accounts('broker', 'o.account_id'),
  key: 'o.id',
  sort: {
    time: 'o.time',
    amount: `o.amount * ${inPln('a.currency')}`,
    symbol: 'i.symbol',
    name: 'lower(coalesce(i.name, o.comment))',
    quantity: 'o.quantity',
    price: `o.price * ${inPln('coalesce(o.currency, i.currency, a.currency)')}`,
    account: 'lower(a.name)',
    result: 'made.result',
    pct: 'made.pct',
  },
  defaultSort: '-time',
  search: ['i.symbol', 'i.name', 'o.comment'],
  filters: {
    account: filter.id('o.account_id'),
    accountType: filter.oneOf('a.wrapper', ACCOUNT_TYPES),
    money: filter.option(MONEY),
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
/** A share without a close for longer than this has no current price. */
export const STALE_DAYS = 10;
/** NBP has no table on free days, so rates a few days old are still the current ones. */
const FX_FRESH_DAYS = 5;

/** One holding in one currency, for one row of a table. */
const shownOf = (
  h: EngineResult['holdings'][number],
  session: { change: number; before: number } | null,
  currency: string,
) => {
  const profit = h.value - h.cost;
  return {
    currency,
    avgCost: h.quantity ? round(h.cost / h.quantity, 4) : null,
    price: round(h.price, 4),
    value: round(h.value),
    profit: round(profit),
    profitPct: h.cost > 0 ? round(profit / h.cost, 4) : null,
    total: round(profit + h.realized + h.income),
    day: session && round(session.change),
    dayPct: session && session.before > 0 ? round(session.change / session.before, 4) : null,
  };
};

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

/** Typed prices on the days without a quote, turned into shares of today and the currency of the quotes. */
export function withTyped(
  i: EngineInstrument,
  typed: { date: string; price: number; currency: string }[],
  fx: Fx,
): EngineInstrument['prices'] {
  const quoted = new Set(i.prices.map((p) => p.date));
  const own = typed
    .filter((t) => !quoted.has(t.date))
    .map((t) => {
      const same = majorOf(i.currency!) === t.currency;
      const rate = same ? 1 / unitOf(i.currency!) : fx(t.currency, t.date) / fx(i.currency!, t.date);
      return { date: t.date, close: (t.price * rate) / sharesSince(i.splits, t.date), typed: true };
    });
  return own.length ? [...i.prices, ...own].sort((a, b) => a.date.localeCompare(b.date)) : i.prices;
}

const NAMES: Record<QuotedBy, string> = { yahoo: 'Yahoo Finance', eodhd: 'EODHD', gpw: 'GPW Catalyst' };
const nameOf = (by: QuotedBy | null) => by && NAMES[by];

/** What was usually paid for one unit; the nominal value of a listed bond follows from it. */
function usualPrice(ops: EngineOp[], instrumentId: number): number | null {
  const paid = ops
    .filter((o) => o.instrumentId === instrumentId && (o.type === 'buy' || o.type === 'sell') && o.price)
    .map((o) => o.price!)
    .sort((a, b) => a - b);
  return paid[Math.ceil(paid.length / 2) - 1] ?? null;
}

@Injectable()
export class InvestmentsService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly sync: PriceSync,
    private readonly source: PriceSource,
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
    return (await this.counted(await this.scopeOf(m), chosen)).portfolio;
  }

  /** The portfolio with every day it was counted from: its value and total result, as on the chart. */
  async withHistory(scope: Scope) {
    const { portfolio, points } = await this.counted(scope);
    return {
      portfolio,
      dates: points.map((p) => p.date),
      value: points.map((p) => round(p.value)),
      result: points.map((p) => round(pnlOf(p, 'total'))),
    };
  }

  private async counted(scope: Scope, chosen: AccountPick = {}) {
    const accounts = await this.accounts(scope);
    const pick = (need: 'full' | 'balance') => this.pick(scope, accounts, chosen, need);
    const full = pick('full');
    const valueOnly = pick('balance').filter((id) => !full.includes(id));
    const [data, months, values] = await Promise.all([
      this.load(full, chosen),
      this.priceIndex(),
      valueOnly.length ? this.load(valueOnly, chosen) : undefined,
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
        const session = stale || h.priceSource !== 'market' ? null : lastSession(h, i, data.fx);
        const own = chosen.money === 'original' && currency ? { h: q, fx: unitOf, currency } : null;
        const near = own && session ? lastSession(q, i, (c) => unitOf(c)) : session;
        const split = currency && currency !== 'PLN' && h.quantity > 0 ? fxSplit(h, q) : null;
        return {
          instrumentId: h.instrumentId,
          symbol: i.symbol,
          name: i.name,
          currency: i.currency,
          bond: i.kind === 'bond' ? bondInfo(i.symbol, today()) : null,
          priceSymbol: i.priceSymbol,
          priceStatus: i.priceStatus,
          quantity: round(h.quantity, 6),
          avgCost: h.quantity ? round(h.cost / h.quantity) : null,
          price: round(h.price),
          priceDate: h.priceDate,
          priceSource: h.priceSource,
          /** Whose quotes they are, by name; null for a price typed in or taken from a trade. */
          quotedBy: h.priceSource === 'market' ? nameOf(i.quotedBy) : null,
          canChange: changeable.has(h.instrumentId),
          stale,
          day: session && {
            date: session.date,
            change: round(session.change),
            pct: session.before > 0 ? round(session.change / session.before, 4) : null,
          },
          cost: round(h.cost),
          value: round(h.value),
          share: 0,
          profit: round(profit),
          profitPct: h.cost > 0 ? round(profit / h.cost, 4) : null,
          realized: round(h.realized),
          income: round(h.income),
          total: round(profit + h.realized + h.income),
          /** The numbers of one row in one currency, the way the reader picked. */
          shown: shownOf(own?.h ?? h, near, own?.currency ?? data.currency),
          quote: currency
            ? {
                currency,
                avgCost: q.quantity ? round(q.cost / q.quantity, 4) : null,
                price: round(q.price, 4),
                value: round(q.value),
                profit: round(q.value - q.cost),
                fromPrice: split && round(split.price),
                fromFx: split && round(profit - round(split.price)),
              }
            : null,
        };
      })
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'pl'));

    // A part of the whole portfolio with free cash, the same as in its composition.
    const cash = freeCash(accounts, ops, new Set(result.oversold), (c) => data.fx(c, today())).reduce(
      (s, c) => s + (c.value ?? 0),
      0,
    );
    shares([...holdings.map((h) => h.value), cash]).forEach((share, i) => {
      if (holdings[i]) holdings[i].share = share;
    });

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

    const portfolio = {
      /** Where prices of shares come from on this server; `off`: people type them in. */
      prices: { source: this.source.id, name: this.source.label },
      /** Currency of the totals and of every amount outside `shown` and `quote`. */
      currency: data.currency,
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
    return { portfolio, points: result.points };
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
      money: chosen.money,
    });
    const quoted =
      chosen.money === 'original' ? new Map(data.run('quote').trades.map((t) => [t.id, t])) : null;
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const all = data.result.trades.filter((t) => t.sold !== null).reverse();
    const shown = all.filter((t) => chosen.year === undefined || Number(t.date.slice(0, 4)) === chosen.year);
    const items = shown.map((t) => {
      const i = data.instruments.get(t.instrumentId)!;
      const quote = quoted && quoteOf(i);
      const s = quote ? quoted.get(t.id)! : t;
      const { cost, from, to } = s.sold!;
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
        currency: quote || data.currency,
        cost: round(cost),
        amount: round(s.amount),
        result: round(s.result!),
        resultPct: cost > 0 ? round(s.result! / cost, 4) : null,
      };
    });
    const sum = (of: (t: Trade) => number) => round(shown.reduce((s, t) => s + of(t), 0));
    return {
      years: [...new Set(all.map((t) => Number(t.date.slice(0, 4))))],
      items,
      totals: {
        currency: data.currency,
        cost: sum((t) => t.sold!.cost),
        amount: sum((t) => t.amount),
        result: sum((t) => t.result!),
      },
    };
  }

  /**
   * `real`: money moved to the prices of each day; ignored while there is no price index or the money
   * is not in PLN. `money: 'original'` is the quote currency when every instrument shown shares it, else PLN.
   */
  async series(m: Member | Scope, chosen: AccountPick = {}, instrumentId?: number, real = false) {
    const all = await this.scopeOf(m);
    const scope = chosen.account === undefined ? all : all.whole;
    const ids = this.pick(scope, await this.accounts(all), chosen, 'full');
    return this.seriesOf(all, ids, { instrumentId, real, money: chosen.money });
  }

  /** The series of the given accounts, which the caller has checked are seen in full. */
  async seriesOf(
    all: Scope,
    ids: number[],
    { instrumentId, real = false, money: chosen }: { instrumentId?: number; real?: boolean; money?: Money },
  ) {
    const data = await this.load(ids, { instrumentId, money: chosen });
    const { instruments } = data;
    const quotes = new Set([...instruments.values()].map(quoteOf));
    const [only] = quotes;
    const stated = data.ops.some((o) => o.type === 'value');
    const own = chosen === 'original' && quotes.size === 1 && only && !stated ? only : null;
    const shown = own ?? data.currency;
    const months = real && shown === 'PLN' ? await this.priceIndex() : [];
    const level = months.length ? priceLevel(months) : undefined;
    const result = data.run(own ? 'quote' : 'PLN', level);
    const p = result.points;
    const redeemed = new Set(data.ops.filter((o) => o.redemption).map((o) => o.id));
    const money = instrumentId === undefined ? this.money(data, p, own, level) : null;
    const names = new Map((money?.missing.length ? await this.accounts(all) : []).map((a) => [a.id, a.name]));
    const story = (mode: 'total' | 'open') =>
      periods(
        p.map((x) => ({ date: x.date, pnl: pnlOf(x, mode) })),
        result.trades,
      ).map((s) => ({ ...s, peak: round(s.peak), end: round(s.end), buysAmount: round(s.buysAmount) }));
    return {
      real: level !== undefined,
      currency: shown,
      dates: p.map((x) => x.date),
      value: p.map((x) => round(x.value)),
      cost: p.map((x) => round(x.cost)),
      realized: p.map((x) => round(x.realized)),
      income: p.map((x) => round(x.income)),
      bought: p.map((x) => round(x.bought)),
      stated: p.map((x) => round(x.stated)),
      /** Free cash and own money paid in on every day; null when some account does not say what was paid in. */
      cash: money?.lines ? money.lines.cash.map((x) => round(x)) : null,
      paid: money?.lines ? money.lines.paid.map((x, i) => round(x + p[i].stated)) : null,
      flows: (money?.lines?.flows ?? []).map((f) => ({ date: f.date, amount: round(f.amount) })),
      /** Accounts without a single deposit in their history. */
      unpaid: (money?.missing ?? []).map((id) => names.get(id)!),
      /** Price level of each day; null when the money is not moved for inflation. */
      level: level ? p.map((x) => level(x.date)) : null,
      trades: result.trades.map((t) => ({
        date: t.date,
        type: t.type,
        redemption: redeemed.has(t.id),
        symbol: instruments.get(t.instrumentId)!.symbol,
        quantity: round(t.quantity, 6),
        amount: round(t.amount),
        result: t.result === null ? null : round(t.result),
      })),
      periods: { total: story('total'), open: story('open') },
      estimated: unquoted(data.ops, instruments),
      market:
        shown === data.currency && !level
          ? await this.marketLine(all.householdId, result, p, data.currency)
          : null,
    };
  }

  /**
   * What every account the member sees is worth in zloty, and the money paid into those seen in full: `flows` is null
   * when some account in `silent` does not say what was paid in, or none says it at all.
   */
  async deposits(scope: Scope) {
    const accounts = await this.accounts(scope);
    const full = scope.ids('broker');
    const others = scope.ids('broker', 'balance').filter((id) => !full.includes(id));
    const [data, rest] = await Promise.all([
      this.load(full, {}),
      others.length ? this.load(others, {}) : undefined,
    ]);
    const { points } = data.result;
    const { lines, missing } = this.money(data, points, null);
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const end = (r?: EngineResult) => r?.points.at(-1)?.value ?? 0;
    return {
      value: round(end(data.result) + end(rest?.result)),
      flows: lines?.flows ?? null,
      since: data.ops.find((o) => o.type !== 'value')?.date ?? null,
      silent: missing.map((id) => names.get(id)!),
    };
  }

  /** Cash and paid-in money beside the points of the chart, in the currency they are in. */
  private money(
    data: Awaited<ReturnType<InvestmentsService['load']>>,
    points: Point[],
    own: string | null,
    level?: PriceLevel,
  ) {
    const { ops, fx } = data;
    const oversold = new Set(data.result.oversold);
    return moneyLines(
      ops,
      points.map((p) => p.date),
      (c, day) => fx(c, day) / (own ? fx(own, day) : 1),
      new Set(
        ops.filter((o) => o.instrumentId !== null && oversold.has(o.instrumentId)).map((o) => o.accountId),
      ),
      new Set(ops.filter((o) => o.type === 'value').map((o) => o.accountId)),
      level,
    );
  }

  /** The fund the household compares with: its own pick or the default. */
  async benchmark(householdId: number) {
    const row = await this.db.one<{
      id: number;
      symbol: string;
      name: string;
      currency: string | null;
      priceSymbol: string | null;
      priceStatus: InstrumentRow['priceStatus'];
      picked: boolean;
      sourceId: number;
    }>(
      `SELECT i.id, i.source_id AS "sourceId", i.symbol, i.name, i.currency, i.source_symbol AS "priceSymbol", i.price_status AS "priceStatus",
              p.benchmark_id IS NOT NULL AS picked
       FROM instruments_of($1) i LEFT JOIN portfolio_plans p ON p.household_id = $1
       WHERE i.id = coalesce(p.benchmark_id, (SELECT id FROM instruments WHERE symbol = $2))`,
      [householdId, DEFAULT_BENCHMARK],
    );
    return row && { ...row, shown: row.priceSymbol ?? this.source.symbolOf(row.symbol) ?? row.symbol };
  }

  /**
   * The market fund: its price in PLN on every day, null before its first quote, and the result of the same
   * purchases put into it. `values` is null while it has no price for the day of the first purchase.
   */
  private async marketLine(householdId: number, result: EngineResult, points: Point[], into: string) {
    const fund = await this.benchmark(householdId);
    if (!fund || !result.trades.length) return null;
    const currency = fund.currency;
    const [prices, fx] = await Promise.all([
      this.db.query<{ date: string; close: number }>(
        'SELECT date::text, close FROM prices WHERE instrument_id = $1 ORDER BY date',
        [fund.sourceId],
      ),
      this.fx([currency ?? 'PLN', into]),
    ]);
    const rate = (day: string) => fx(currency!, day) / fx(into, day);
    const line = currency
      ? market(
          result.trades,
          prices,
          rate,
          points.map((x) => x.date),
        )
      : null;
    const index = currency
      ? indexOn(
          prices,
          rate,
          points.map((x) => x.date),
        )
      : null;
    return { symbol: fund.shown, name: fund.name, values: line && line.map((x) => round(x)), index };
  }

  async operations(m: Member | Scope, query: ListQuery, made: Made[] = []) {
    const scope = await this.scopeOf(m);
    const page = await this.lists.page<{
      id: number;
      time: string;
      type: OpType;
      rawType: string;
      source: 'file' | 'manual' | 'mcp' | 'mail';
      adapter: string | null;
      quantity: number | null;
      comment: string;
      account: string;
      symbol: string | null;
      name: string | null;
      redemption: boolean;
      price: number | null;
      amount: number;
      currency: string;
      priceCurrency: string | null;
      accountId: number;
      instrumentId: number | null;
    }>({ ...OPERATIONS, from: operationTables(made) }, scope, query);
    return {
      ...page,
      items: page.items.map((o) => ({ ...o, canChange: scope.allows('broker', o.accountId, 'write') })),
    };
  }

  /** Every operation the query lets through, with what its sums need. */
  async listed(scope: Scope, query: ListQuery) {
    type Row = { id: number; accountId: number; amount: number; currency: string; date: string };
    const { rows } = await this.lists.totals<{ rows: Row[] }>(
      OPERATIONS,
      scope,
      query,
      `coalesce(json_agg(json_build_object('id', o.id, 'accountId', o.account_id, 'amount', o.amount,
         'currency', a.currency, 'date', o.time::date::text)), '[]') AS rows`,
    );
    return rows;
  }

  async accountRemoval(m: Member, id: number) {
    (await this.access.scope(m)).need('broker', id, 'write');
    return brokerRemoval(this.db, id);
  }

  /** Kept for a day with everything that hung on it. */
  @Writes()
  async removeAccount(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('broker', id, 'write');
    await this.db.tx(async (q) => {
      await removeKept(q, m, 'broker_accounts', id);
    });
  }

  @Writes()
  async restoreAccount(m: Member, id: number): Promise<void> {
    await this.db.tx(async (q) => {
      const done = await restoreKept(q, m, 'broker_accounts', id);
      if (done === 'missing') throw new NotFoundException(problem('common.nothingToRestore'));
      if (done === 'taken') throw new ConflictException(problem('common.accountAddedAgain'));
    });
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
              wrapper = coalesce($4, wrapper), kind_confirmed = kind_confirmed OR $4 IS NOT NULL, broker = coalesce($5, broker),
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

  /**
   * Points an instrument of the household at another symbol of the price source; null goes back to the automatic one.
   * The choice is the household's; the quotes of that symbol are fetched once for everyone who picked it.
   */
  @Writes()
  async setPriceSymbol(m: Member, id: number, priceSymbol: string | null) {
    if (this.source.id === 'off') throw new ConflictException(problem('investments.pricesOff'));
    const scope = await this.access.scope(m);
    const held = await this.db.one(
      'SELECT 1 FROM broker_ops WHERE instrument_id = $1 AND account_id = ANY($2::bigint[]) LIMIT 1',
      [id, scope.ids('broker', 'write')],
    );
    if (!held) throw new NotFoundException(problem('investments.noAsset'));
    await this.db.tx(async (q) => {
      const symbol = priceSymbol?.toUpperCase();
      const [source] = symbol
        ? await q.query<{ id: number }>(
            `INSERT INTO instruments AS i (symbol, name, source_symbol, symbol_of)
             VALUES (CASE $2 WHEN 'yahoo' THEN '=' ELSE '=' || $2 || ':' END || $1, '=' || $1, $1, $2)
             ON CONFLICT (symbol) DO UPDATE SET
               price_status = CASE WHEN i.price_status = 'ok' THEN 'ok' ELSE 'pending' END RETURNING id`,
            [symbol, this.source.id],
          )
        : [];
      await q.query(
        `INSERT INTO instrument_notes (household_id, instrument_id, source_id) VALUES ($1, $2, $3)
         ON CONFLICT (household_id, instrument_id) DO UPDATE SET source_id = excluded.source_id`,
        [m.householdId, id, source?.id ?? null],
      );
    });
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
    f: { instrumentId?: number; money?: Money },
  ): Promise<{
    /** What amounts are in, except in the `quote` view. */
    currency: string;
    result: EngineResult;
    run: (view: View, level?: PriceLevel) => EngineResult;
    instruments: Map<number, InstrumentRow>;
    ops: EngineOp[];
    fx: Fx;
  }> {
    const ops = await this.db.query<EngineOp>(
      `SELECT o.id, o.account_id AS "accountId", o.instrument_id AS "instrumentId", o.type, o.time::date AS date,
              o.time, o.quantity, o.price, o.amount, a.currency, o.currency AS "priceCurrency",
              o.fx_rate AS "fxRate", o.fx_source AS "fxSource", ${REDEMPTION} AS redemption
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       LEFT JOIN LATERAL instrument_of(a.household_id, o.instrument_id) i ON true
       WHERE o.account_id = ANY($1::bigint[]) AND ($2::bigint IS NULL OR o.instrument_id = $2)
       ORDER BY o.time, o.id`,
      [accountIds, f.instrumentId ?? null],
    );
    const traded = new Set(ops.filter((o) => o.quantity).map((o) => o.instrumentId!));
    // Dividends of shares never bought here (e.g. a cut export) still need their instrument.
    const ids = [...new Set(ops.map((o) => o.instrumentId).filter((x): x is number => x !== null))];
    const rows = await this.db.query<InstrumentRow & { percent: boolean }>(
      `SELECT i.id, i.symbol, i.name, i.kind, i.currency, i.source_symbol AS "priceSymbol",
              i.price_status AS "priceStatus", i.source_id AS "sourceId", i.percent, i.price_source AS "quotedBy"
       FROM instruments_of((SELECT household_id FROM broker_accounts WHERE id = ANY($2::bigint[]) LIMIT 1)) i
       WHERE i.id = ANY($1)`,
      [ids, accountIds],
    );
    const sources = (of: typeof rows) => [...new Set(of.map((r) => r.sourceId))];
    const [prices, splits, typed] = await Promise.all([
      // Thousands of days: one text split here is read many times faster than an array.
      this.db.query<{ id: number; dates: string; closes: string }>(
        `SELECT instrument_id AS id, string_agg(date::text, ',' ORDER BY date) AS dates,
                string_agg(close::text, ',' ORDER BY date) AS closes
         FROM prices WHERE instrument_id = ANY($1) GROUP BY 1`,
        [sources(rows.filter((r) => traded.has(r.id)))],
      ),
      this.db.query<{ id: number; date: string; ratio: number }>(
        'SELECT instrument_id AS id, date, ratio FROM splits WHERE instrument_id = ANY($1) ORDER BY date',
        [sources(rows)],
      ),
      this.db.query<{ id: number; date: string; price: number; currency: string }>(
        `SELECT instrument_id AS id, date, price, currency FROM typed_prices
         WHERE household_id = (SELECT household_id FROM broker_accounts WHERE id = ANY($2::bigint[]) LIMIT 1)
           AND instrument_id = ANY($1) ORDER BY date`,
        [ids, accountIds],
      ),
    ]);
    const quotes = new Map(
      prices.map((p) => {
        const closes = p.closes.split(',');
        return [p.id, p.dates.split(',').map((date, i) => ({ date, close: Number(closes[i]) }))];
      }),
    );
    const instruments = new Map<number, InstrumentRow>();
    for (const { sourceId, percent, ...r } of rows) {
      const p = traded.has(r.id) ? quotes.get(sourceId) : undefined;
      const unit = percent ? nominalOf(usualPrice(ops, r.id)) / 100 : 1;
      instruments.set(r.id, {
        ...r,
        sourceId,
        priceStatus: traded.has(r.id) ? r.priceStatus : 'ok',
        prices: (p ?? []).map((x) => ({ date: x.date, close: x.close * unit })),
        splits: splits.filter((s) => s.id === sourceId),
      });
    }
    // A share no source has quoted yet is counted in what its prices were typed in.
    for (const t of typed) instruments.get(t.id)!.currency ??= t.currency;
    const wanted = f.money && f.money !== 'original' ? f.money : 'PLN';
    const currencies = [
      ...ops.map((o) => o.currency),
      ...[...instruments.values()].map((r) => r.currency ?? 'PLN'),
      ...typed.map((t) => t.currency),
    ];
    const { fx, currency } = await this.fxInto(wanted, currencies, ops[0]?.date);
    for (const [id, own] of Map.groupBy(typed, (t) => t.id)) {
      const i = instruments.get(id)!;
      i.prices = withTyped(i, own, fx);
    }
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
      currency,
      get result() {
        return (pln ??= run('PLN'));
      },
      run,
      instruments,
      ops,
      fx,
    };
  }

  /** Rates into the wanted currency; zloty when its NBP rates cannot be had, never a made-up one. */
  async fxInto(wanted: string, currencies: string[], from = today()) {
    const pln = async () => ({ fx: await this.fx(currencies), currency: 'PLN' });
    if (wanted === 'PLN') return pln();
    const table = async () => (await this.rates.tables([wanted])).get(wanted);
    let t = await table();
    // Rates of a currency nobody holds are fetched when first asked for, then only once they get old.
    if (!t || t.dates[0]! > from || t.dates.at(-1)! < addDays(today(), -FX_FRESH_DAYS)) {
      await this.sync.ensureFx(wanted, from).catch(() => undefined);
      t = await table();
    }
    if (!t?.dates.length) return pln();
    const fx = await this.fx([...currencies, wanted]);
    return { fx: ((c, day) => fx(c, day) / fx(wanted, day)) as Fx, currency: wanted };
  }

  private async fx(currencies: string[]): Promise<Fx> {
    const rate = await this.rates.load(currencies, true);
    // Rates still on their way: the unit keeps the page alive, `syncing` tells the reader to wait.
    return (currency, date) => rate(currency, date) ?? unitOf(currency);
  }
}
