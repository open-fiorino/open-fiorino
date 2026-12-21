import { DAY_MS } from '../common/dates.js';
import { majorOf, unitOf } from '../prices/currency.js';

/**
 * Portfolio valuation day by day. Pure: no database, no clock.
 * Money is in PLN, or with `view: 'quote'` in the quote currency of each instrument. Quantities are in
 * today's units, i.e. adjusted for every split, the way stored closes are.
 */
export type FxSource = 'entered' | 'account' | 'nbp';

export interface EngineOp {
  id: number;
  accountId: number;
  instrumentId: number | null;
  type: string;
  date: string;
  time: string;
  quantity: number | null;
  price: number | null;
  /** Account currency, signed. */
  amount: number;
  currency: string;
  /** Currency of `price`; null: the instrument's. */
  priceCurrency?: string | null;
  /** Account currency per one unit of `priceCurrency`. */
  fxRate?: number | null;
  fxSource?: FxSource;
  /** Bonds paid back by the issuer; saved as a sale. */
  redemption?: boolean;
}

export interface EngineInstrument {
  id: number;
  currency: string | null;
  /** `typed`: by the home, for a day without a quote. */
  prices: { date: string; close: number; typed?: boolean }[];
  splits: { date: string; ratio: number }[];
}

export type Fx = (currency: string, date: string) => number;

/** `PLN`: everything in zloty. `quote`: each instrument in the major unit of its quote currency. */
export type View = 'PLN' | 'quote';

/**
 * Account currency per one unit of the price currency: the rate typed in, else the one implied by the
 * amount paid on the account, else the NBP rate of the day.
 */
export function rateOf(
  t: {
    quantity?: number | null;
    price?: number | null;
    amount: number | null;
    fxRate?: number | null;
    fxSource?: FxSource;
  },
  nbp: () => number,
): { rate: number; source: FxSource } {
  if (t.fxSource === 'entered' && t.fxRate) return { rate: t.fxRate, source: 'entered' };
  const value = (t.quantity ?? 0) * (t.price ?? 0);
  if (value > 0 && t.amount) return { rate: Math.abs(t.amount) / value, source: 'account' };
  return { rate: t.fxRate ?? nbp(), source: 'nbp' };
}

/** Quote currency of an instrument in its major unit; null when not known. */
export const quoteOf = (ins: { currency: string | null } | undefined) =>
  ins?.currency ? majorOf(ins.currency) : null;

/**
 * Splits the result in PLN of shares quoted in another currency into the part from the price and the
 * part from the exchange rate. Both parts are in PLN and add up to the result.
 */
export function fxSplit(
  pln: { value: number; cost: number },
  quote: { value: number; cost: number },
): { price: number; fx: number } | null {
  if (!quote.value || !pln.value) return null;
  const price = (quote.value - quote.cost) * (pln.value / quote.value);
  return { price, fx: pln.value - pln.cost - price };
}

/** Consumer price level of the month a day falls in. */
export type PriceLevel = (date: string) => number;

/**
 * Monthly price index as a function of a day. A month after the last known one takes the last known
 * value, a month before the first known one the first.
 */
export function priceLevel(months: { month: string; value: number }[]): PriceLevel {
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const byMonth = new Map(sorted.map((m) => [m.month, m.value]));
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) return () => 1;
  return (date) => {
    const month = date.slice(0, 7);
    const known = byMonth.get(month);
    if (known !== undefined) return known;
    if (month > last.month) return last.value;
    if (month < first.month) return first.value;
    let value = first.value;
    for (const m of sorted) {
      if (m.month > month) break;
      value = m.value;
    }
    return value;
  };
}

export interface Point {
  date: string;
  /** Market value of what is held. */
  value: number;
  /** What the held shares cost (FIFO). */
  cost: number;
  /** Result of finished sales so far. */
  realized: number;
  /** Dividends and interest of held instruments minus tax at source and trading fees so far. */
  income: number;
  /** Money spent on purchases so far. */
  bought: number;
  /** The part of `value` and `cost` known only as a stated value (e.g. PPK), so with no result of its own. */
  stated: number;
}

/** Shares of one purchase, or the part of them still held or sold at once. `id` is the purchase. */
export interface Lot {
  id: number;
  date: string;
  quantity: number;
  cost: number;
}

export interface Holding {
  accountId: number;
  instrumentId: number;
  quantity: number;
  cost: number;
  value: number;
  realized: number;
  income: number;
  /** Last known price in PLN per share and its day; `traded`: neither a quote nor a typed price was there. */
  price: number;
  priceDate: string;
  priceSource: 'market' | 'typed' | 'traded';
  /** What is still held, purchase by purchase, oldest first. */
  lots: Lot[];
}

export interface Trade {
  id: number;
  date: string;
  type: 'buy' | 'sell';
  accountId: number;
  instrumentId: number;
  quantity: number;
  amount: number;
  /** Result of a sale. */
  result: number | null;
  /** What the sold shares cost and the days of their first and last purchase; null for a purchase. */
  sold: { cost: number; from: string; to: string; lots: Lot[] } | null;
}

/** Last value stated for an account without trades (e.g. PPK), in the view's currency. */
export interface Snapshot {
  accountId: number;
  date: string;
  value: number;
  /** Value at the first statement: the change since then includes contributions, so it is no profit. */
  first: number;
  firstDate: string;
}

export interface EngineResult {
  points: Point[];
  holdings: Holding[];
  snapshots: Snapshot[];
  trades: Trade[];
  /** Instruments sold in a larger number than ever bought: the history is incomplete. */
  oversold: number[];
}

interface Position {
  accountId: number;
  instrumentId: number;
  /** `base`: the cost divided by the price level of its day, i.e. in money of a fixed level. */
  lots: (Lot & { base: number })[];
  quantity: number;
  cost: number;
  base: number;
  realized: number;
  income: number;
}

const EPS = 1e-7;
const INCOME = new Set(['dividend', 'tax', 'fee', 'interest']);

/** Cursor over a date-ordered list: last item not later than the asked day. Days must not go back. */
function cursor<T extends { date: string }>(list: T[]) {
  let i = -1;
  return (day: string): T | undefined => {
    while (i + 1 < list.length && list[i + 1].date <= day) i++;
    return list[i];
  };
}

/**
 * How many of today's shares one share from the trade was. A statement made after a split may already
 * hold adjusted numbers, so the market price of that day decides.
 */
export function splitFactor(op: EngineOp, ins: EngineInstrument): number {
  const factor = ins.splits.filter((s) => s.date > op.date).reduce((f, s) => f * s.ratio, 1);
  if (factor === 1 || !op.price) return factor;
  const market = cursor(ins.prices)(op.date);
  if (!market?.close) return factor;
  const ratio = op.price / market.close;
  return Math.abs(Math.log(ratio / factor)) <= Math.abs(Math.log(ratio)) ? factor : 1;
}

/**
 * With `level`, the money in points (cost, realized, income, bought) is moved from the day it was
 * spent or received to the price level of each point's day. Holdings and trades stay nominal.
 */
export function valuate(
  ops: EngineOp[],
  instruments: Map<number, EngineInstrument>,
  fx: Fx,
  to: string,
  level: PriceLevel = () => 1,
  view: View = 'PLN',
): EngineResult {
  const sorted = [...ops].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.time.localeCompare(b.time) ||
      Number(a.type === 'sell') - Number(b.type === 'sell') ||
      a.id - b.id,
  );
  const relevant = sorted.filter(
    (o) =>
      o.type === 'value' ||
      (o.instrumentId !== null && (o.type === 'buy' || o.type === 'sell' || INCOME.has(o.type))),
  );
  const positions = new Map<string, Position>();
  const quotes = new Map<number, (day: string) => EngineInstrument['prices'][number] | undefined>();
  const traded = new Map<number, { date: string; price: number }>();
  const trades: Trade[] = [];
  const points: Point[] = [];
  const oversold = new Set<number>();
  const stated = new Map<number, { date: string; amount: number; currency: string; first?: Snapshot }>();
  if (!relevant.length || relevant[0].date > to) {
    return { points, holdings: [], snapshots: [], trades, oversold: [] };
  }

  let realizedBase = 0;
  let incomeBase = 0;
  let boughtBase = 0;

  /** Signed money of an operation in the view's currency. */
  const moneyOf = (o: EngineOp, ins: EngineInstrument | undefined): number => {
    const priced = o.priceCurrency ?? ins?.currency ?? o.currency;
    const nbp = () => fx(priced, o.date) / fx(o.currency, o.date);
    const trade = o.type === 'buy' || o.type === 'sell';
    const { rate, source } = trade ? rateOf(o, nbp) : { rate: o.fxRate ?? nbp(), source: 'nbp' };
    const value = trade ? (o.quantity ?? 0) * (o.price ?? 0) : 0;
    const sign = Math.sign(o.amount) || (o.type === 'buy' ? -1 : 1);
    const inAccount = source === 'entered' && value > 0 ? sign * value * rate : o.amount;
    if (view === 'PLN') return inAccount * fx(o.currency, o.date);
    const quote = quoteOf(ins) ?? majorOf(priced);
    if (majorOf(priced) !== quote) return (inAccount * fx(o.currency, o.date)) / fx(quote, o.date);
    if (value > 0) return sign * value * unitOf(priced);
    return (inAccount / rate) * unitOf(priced);
  };

  /** A stated value in the view's currency on `day`; the account's own currency in the quote view. */
  const statedOn = (s: { amount: number; currency: string }, day: string) =>
    view === 'PLN' ? s.amount * fx(s.currency, day) : s.amount;

  const apply = (o: EngineOp) => {
    if (o.type === 'value') {
      const before = stated.get(o.accountId);
      const first = before?.first ?? {
        accountId: o.accountId,
        date: o.date,
        value: 0,
        first: statedOn(o, o.date),
        firstDate: o.date,
      };
      stated.set(o.accountId, { date: o.date, amount: o.amount, currency: o.currency, first });
      return;
    }
    const instrumentId = o.instrumentId!;
    const key = `${o.accountId}|${instrumentId}`;
    let p = positions.get(key);
    if (!p) {
      p = {
        accountId: o.accountId,
        instrumentId,
        lots: [],
        quantity: 0,
        cost: 0,
        base: 0,
        realized: 0,
        income: 0,
      };
      positions.set(key, p);
    }
    const ins = instruments.get(instrumentId);
    const amount = moneyOf(o, ins);
    const at = level(o.date);
    if (INCOME.has(o.type)) {
      p.income += amount;
      incomeBase += amount / at;
      return;
    }
    const quantity = (o.quantity ?? 0) * (ins ? splitFactor(o, ins) : 1);
    if (quantity <= 0) return;
    traded.set(instrumentId, { date: o.date, price: Math.abs(amount) / quantity });
    const trade: Trade = {
      id: o.id,
      date: o.date,
      type: o.type as 'buy' | 'sell',
      accountId: o.accountId,
      instrumentId,
      quantity,
      amount: Math.abs(amount),
      result: null,
      sold: null,
    };
    if (o.type === 'buy') {
      p.lots.push({ id: o.id, date: o.date, quantity, cost: -amount, base: -amount / at });
      p.quantity += quantity;
      p.cost -= amount;
      p.base -= amount / at;
      boughtBase -= amount / at;
    } else {
      let left = quantity;
      let cost = 0;
      let base = 0;
      const from = p.lots[0]?.date ?? o.date;
      let to = from;
      const lots: Lot[] = [];
      while (left > EPS && p.lots.length) {
        const lot = p.lots[0];
        const take = Math.min(left, lot.quantity);
        const part = lot.cost * (take / lot.quantity);
        const partBase = lot.base * (take / lot.quantity);
        cost += part;
        to = lot.date;
        lots.push({ id: lot.id, date: lot.date, quantity: take, cost: part });
        base += partBase;
        lot.cost -= part;
        lot.base -= partBase;
        lot.quantity -= take;
        left -= take;
        if (lot.quantity <= EPS) p.lots.shift();
      }
      if (left > quantity * 1e-4) oversold.add(instrumentId);
      // Shares of unknown origin bring neither profit nor loss.
      const proceeds = amount * ((quantity - left) / quantity);
      trade.result = proceeds - cost;
      trade.sold = { cost, from, to, lots };
      p.quantity = p.lots.reduce((s, l) => s + l.quantity, 0);
      p.cost = p.lots.reduce((s, l) => s + l.cost, 0);
      p.base = p.lots.reduce((s, l) => s + l.base, 0);
      p.realized += trade.result;
      realizedBase += proceeds / at - base;
    }
    trades.push(trade);
  };

  const priceOf = (id: number, day: string) => {
    const ins = instruments.get(id);
    let quote = quotes.get(id);
    if (!quote) {
      quote = cursor(ins?.prices ?? []);
      quotes.set(id, quote);
    }
    const q = quote(day);
    if (q && ins?.currency) {
      const rate = view === 'PLN' ? fx(ins.currency, day) : unitOf(ins.currency);
      return {
        price: q.close * rate,
        date: q.date,
        source: q.typed ? ('typed' as const) : ('market' as const),
      };
    }
    const t = traded.get(id);
    if (!t) return { price: 0, date: day, source: 'traded' as const };
    return { price: betweenTrades(id, day, t), date: t.date, source: 'traded' as const };
  };

  /** Without quotes the price moves evenly from one trade to the next, instead of jumping on its day. */
  const later = new Map<number, { date: string; price: number }[]>();
  for (const o of relevant) {
    if ((o.type !== 'buy' && o.type !== 'sell') || o.instrumentId === null || !o.quantity) continue;
    const ins = instruments.get(o.instrumentId);
    const quantity = o.quantity * (ins ? splitFactor(o, ins) : 1);
    const list = later.get(o.instrumentId) ?? [];
    list.push({ date: o.date, price: Math.abs(moneyOf(o, ins)) / quantity });
    later.set(o.instrumentId, list);
  }
  const betweenTrades = (id: number, day: string, last: { date: string; price: number }) => {
    const next = later.get(id)?.find((x) => x.date > day);
    if (!next) return last.price;
    const [a, b, now] = [last.date, next.date, day].map((d) => Date.parse(d));
    return last.price + ((next.price - last.price) * (now! - a!)) / (b! - a!);
  };

  let i = 0;
  const end = Date.parse(to);
  for (let at = Date.parse(relevant[0].date); at <= end; at += DAY_MS) {
    const date = new Date(at);
    const day = date.toISOString().slice(0, 10);
    let touched = false;
    while (i < relevant.length && relevant[i].date <= day) {
      apply(relevant[i++]);
      touched = true;
    }
    if (date.getUTCDay() % 6 === 0 && !touched && day !== to) continue;
    let value = 0;
    let base = 0;
    for (const p of positions.values()) {
      if (p.quantity <= EPS) continue;
      value += p.quantity * priceOf(p.instrumentId, day).price;
      base += p.base;
    }
    const now = level(day);
    let statedValue = 0;
    for (const s of stated.values()) statedValue += statedOn(s, day);
    points.push({
      date: day,
      value: value + statedValue,
      // A stated value is its own cost: without trades nothing tells contributions from profit.
      cost: base * now + statedValue,
      realized: realizedBase * now,
      income: incomeBase * now,
      bought: boughtBase * now,
      stated: statedValue,
    });
  }

  const holdings = [...positions.values()].map((p): Holding => {
    const q = priceOf(p.instrumentId, to);
    const held = p.quantity > EPS;
    return {
      accountId: p.accountId,
      instrumentId: p.instrumentId,
      quantity: held ? p.quantity : 0,
      cost: held ? p.cost : 0,
      value: held ? p.quantity * q.price : 0,
      realized: p.realized,
      income: p.income,
      price: q.price,
      priceDate: q.date,
      priceSource: q.source,
      lots: held ? p.lots.map(({ id, date, quantity, cost }) => ({ id, date, quantity, cost })) : [],
    };
  });
  const snapshots = [...stated.values()].map((s): Snapshot => ({
    ...s.first!,
    date: s.date,
    value: statedOn(s, to),
  }));
  return { points, holdings, snapshots, trades, oversold: [...oversold] };
}

/**
 * What the last session with a quote changed, in PLN, and the value it is measured against. Shares bought
 * on that very day count from their cost. null without two quotes to compare.
 */
export function lastSession(
  held: Pick<Holding, 'quantity' | 'value' | 'lots'>,
  ins: EngineInstrument,
  fx: Fx,
): { date: string; change: number; before: number } | null {
  const [prev, last] = ins.prices.slice(-2);
  if (!prev || !last || !ins.currency || held.quantity <= 0) return null;
  const price = prev.close * fx(ins.currency, prev.date);
  const before = held.lots.reduce((s, l) => s + (l.date >= last.date ? l.cost : l.quantity * price), 0);
  return { date: last.date, change: held.value - before, before };
}

export interface Period {
  from: string;
  to: string;
  sign: 1 | -1;
  /** Best result for a period above zero, worst for one below. */
  peak: number;
  peakDate: string;
  end: number;
  buys: number;
  buysAmount: number;
  sells: number;
}

/** Stretches above and below zero. Ones shorter than `minDays` trading days join their neighbours. */
export function periods(series: { date: string; pnl: number }[], trades: Trade[], minDays = 5): Period[] {
  const runs: { a: number; b: number; sign: 1 | -1 }[] = [];
  series.forEach((p, i) => {
    const last = runs.at(-1);
    const sign = Math.abs(p.pnl) < 0.005 ? (last?.sign ?? 0) : p.pnl > 0 ? 1 : -1;
    if (!sign) return;
    if (last?.sign === sign) last.b = i;
    else runs.push({ a: last ? i : 0, b: i, sign });
  });
  for (;;) {
    if (runs.length < 2) break;
    let k = 0;
    runs.forEach((r, i) => {
      if (r.b - r.a < runs[k].b - runs[k].a) k = i;
    });
    if (runs[k].b - runs[k].a + 1 >= minDays) break;
    // The newest stretch is what the reader sees today, so it stays however short it is.
    if (k === runs.length - 1) {
      const rest = runs.slice(0, -1);
      k = rest.reduce((m, r, i) => (r.b - r.a < rest[m].b - rest[m].a ? i : m), 0);
      if (rest[k].b - rest[k].a + 1 >= minDays || rest.length < 2) break;
    }
    const prev = runs[k - 1];
    const next = runs[k + 1];
    if (prev) runs.splice(k - 1, 3, { a: prev.a, b: next.b, sign: prev.sign });
    else runs.splice(k, 2, { a: runs[k].a, b: next.b, sign: next.sign });
  }
  return runs.map(({ a, b, sign }) => {
    let peak = a;
    for (let i = a; i <= b; i++) if (series[i].pnl * sign > series[peak].pnl * sign) peak = i;
    const inside = trades.filter((t) => t.date >= series[a].date && t.date <= series[b].date);
    const buys = inside.filter((t) => t.type === 'buy');
    return {
      from: series[a].date,
      to: series[b].date,
      sign,
      peak: series[peak].pnl,
      peakDate: series[peak].date,
      end: series[b].pnl,
      buys: buys.length,
      buysAmount: buys.reduce((s, t) => s + t.amount, 0),
      sells: inside.length - buys.length,
    };
  });
}

/**
 * The most own money that was in the portfolio at once, so far: money from sales and dividends that went
 * into the next purchase is not counted again. The base of every percentage of the whole result.
 */
export function ownMoney(points: Point[]): number {
  return points.reduce((max, p) => Math.max(max, p.cost - p.stated - p.realized - p.income), 0);
}

/** Yearly rate at which the flows (money out negative) sum to zero; null when there is no such rate or for
 * less than a year, where a yearly rate would only be a guess (GIPS: such returns are not annualized). */
export function xirr(flows: { date: string; amount: number }[]): number | null {
  if (!flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;
  const t0 = Math.min(...flows.map((f) => Date.parse(f.date)));
  const at = flows.map((f) => ({ years: (Date.parse(f.date) - t0) / (365 * 86_400_000), amount: f.amount }));
  if (Math.max(...at.map((f) => f.years)) < 1) return null;
  const npv = (rate: number) => at.reduce((s, f) => s + f.amount / (1 + rate) ** f.years, 0);
  let lo = -0.99;
  let hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
