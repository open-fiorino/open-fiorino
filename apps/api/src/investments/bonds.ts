import type { EngineOp } from './engine.js';
import { BOND_RATES } from './bond-rates.js';
import { addDays, daysBetween, monthEnd } from '../common/dates.js';
import { tr } from '../i18n/texts.js';

/**
 * Polish retail treasury bonds valued the way the Ministry of Finance interest tables do. Pure: no
 * database, no clock. How it works and its limits: docs/bonds.md.
 */
interface BondKind {
  /** Months to the redemption, and in one interest period. */
  months: number;
  period: 1 | 3 | 12;
  /** Interest is added to the bond and paid at the redemption; otherwise it is paid after every period. */
  capitalized: boolean;
  label: string;
}
const BOND_TYPES = {
  OTS: { months: 3, period: 3, capitalized: true, label: tr('investments.bondOts') },
  ROR: { months: 12, period: 1, capitalized: false, label: tr('investments.bondRor') },
  DOR: { months: 24, period: 1, capitalized: false, label: tr('investments.bondDor') },
  TOS: { months: 36, period: 12, capitalized: true, label: tr('investments.bondTos') },
  COI: { months: 48, period: 12, capitalized: false, label: tr('investments.bondCoi') },
  EDO: { months: 120, period: 12, capitalized: true, label: tr('investments.bondEdo') },
  ROS: { months: 72, period: 12, capitalized: true, label: tr('investments.bondRos') },
  ROD: { months: 144, period: 12, capitalized: true, label: tr('investments.bondRod') },
} as const satisfies Record<string, BondKind>;
export type BondType = keyof typeof BOND_TYPES;
const TYPES: Record<BondType, BondKind> = BOND_TYPES;
/**
 * What an early redemption takes from one bond in zloty, from the first day of sale of a series on, the newest first. From
 * the issue letters of the series in `bond-rates.ts`; an older one has no fee here. OTS then give no interest instead.
 */
const FEES: Record<BondType, readonly (readonly [from: string, fee: number])[]> = {
  OTS: [['2016-01-01', 0]],
  ROR: [['2025-12-01', 0.5]],
  DOR: [['2024-12-01', 0.7]],
  TOS: [
    ['2024-09-01', 1],
    ['2023-12-01', 0.7],
  ],
  COI: [
    ['2024-09-01', 2],
    ['2022-12-01', 0.7],
  ],
  EDO: [
    ['2024-09-01', 3],
    ['2016-12-01', 2],
  ],
  ROS: [
    ['2024-09-01', 2],
    ['2020-12-01', 0.7],
  ],
  ROD: [
    ['2024-09-01', 3],
    ['2016-10-01', 2],
  ],
};
/** How many interest periods the bonds of a kind have. */
const periodsOf = (type: BondType) => TYPES[type].months / TYPES[type].period;

/** Price of one bond on the day of purchase; a bond bought for an older one (zamiana) is cheaper. */
export const BOND_NOMINAL = 100;

export interface BondSeries {
  series: string;
  type: BondType;
  /** First and last day of the month the series was sold in. */
  firstDay: string;
  lastDay: string;
  /** Rate of each interest period in percent a year, from the tables; missing: not published here. */
  rates: (number | null)[];
}

/** The same day `n` months later, or the last day of a month that is shorter. */
function addMonths(d: string, n: number): string {
  const month = Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 + n;
  const [y, m] = [Math.floor(month / 12), (month % 12) + 1];
  const last = monthEnd(y, m);
  const day = `${last.slice(0, 8)}${d.slice(8)}`;
  return day < last ? day : last;
}
/** Rounds to the grosz the way the tables do, half up. */
const grosz = (x: number) => Math.round(x * 100 + 1e-9) / 100;

/** Rates read from newer tables since the app started, by series and period; the ones in the code come first. */
const learned = new Map<string, number>();
export function learnRates(rates: { series: string; period: number; rate: number }[]): void {
  for (const r of rates) learned.set(`${r.series} ${r.period}`, r.rate);
}

/** `EDO0534`: ten-year bonds maturing in May 2034, so sold in May 2024. Null for anything else. */
export function bondSeries(name: string): BondSeries | null {
  const m = /^([A-Z]{3})(0[1-9]|1[0-2])(\d{2})$/.exec(name.trim().toUpperCase());
  if (!m || !(m[1]! in BOND_TYPES)) return null;
  const type = m[1] as BondType;
  const firstDay = addMonths(`20${m[3]}-${m[2]}-01`, -TYPES[type].months);
  const lastDay = monthEnd(Number(firstDay.slice(0, 4)), Number(firstDay.slice(5, 7)));
  const series = m[0];
  const rates = Array.from(
    { length: periodsOf(type) },
    (_, k) => BOND_RATES[series]?.[k] ?? learned.get(`${series} ${k + 1}`) ?? null,
  );
  return { series, type, firstDay, lastDay, rates };
}

/** Periods of these series that start by `day` without a known rate, each once, with the day the first bonds enter it. */
export function missingRates(all: BondSeries[], day: string) {
  const out = new Map<string, { series: string; period: number; from: string }>();
  for (const s of all) {
    s.rates.forEach((rate, k) => {
      const from = addMonths(s.firstDay, k * TYPES[s.type].period);
      if (rate === null && from <= day)
        out.set(`${s.series} ${k + 1}`, { series: s.series, period: k + 1, from });
    });
  }
  return [...out.values()];
}

/** One bond holding is a series bought on one day: interest runs from that day. */
export const bondSymbol = (series: string, purchase: string) => `${series.toUpperCase()}@${purchase}`;

export function parseBondSymbol(symbol: string): { series: BondSeries; purchase: string } | null {
  const m = /^([A-Z]{3}\d{4})@(\d{4}-\d{2}-\d{2})$/.exec(symbol.trim().toUpperCase());
  const series = m && bondSeries(m[1]);
  if (!m || !series || m[2] < series.firstDay || m[2] > series.lastDay) return null;
  return { series, purchase: m[2] };
}

export interface BondValue {
  /** Value of one bond: the price plus interest not paid out yet. */
  value: number;
  /** Interest period, 1-based; past the last one the bond has matured. */
  period: number;
  /** Rate of that period in percent; null when the table for it is not known. */
  rate: number | null;
  matured: boolean;
}

/**
 * First days of the interest periods of a bond bought on `purchase`; the last one is the redemption. Tables of
 * yearly periods are for a purchase on the first day of sale and move by the days after it, as the note under each
 * says. Shorter periods run from the same day of each month, or its last day (attachment to the issue letter).
 */
function periodDays(s: BondSeries, purchase: string): string[] {
  const { period } = TYPES[s.type];
  const shift = period === 12 ? daysBetween(s.firstDay, purchase) : 0;
  const first = period === 12 ? s.firstDay : purchase;
  return Array.from({ length: periodsOf(s.type) + 1 }, (_, k) =>
    addDays(addMonths(first, k * period), shift),
  );
}

/** Interest of a whole period at `rate` percent a year on `capital`, not rounded. */
function periodInterest(s: BondSeries, capital: number, rate: number): number {
  const { period } = TYPES[s.type];
  // The issue letter of OTS names one sum for everyone, by the days of a purchase on the first day of sale.
  const share = period === 3 ? daysBetween(s.firstDay, addMonths(s.firstDay, 3)) / 365 : period / 12;
  return (capital * rate * share) / 100;
}

/**
 * Interest already added to the price at the start of each period, per one bond, not rounded: the tables compound
 * the exact amount. Null from the first period whose rate is unknown.
 */
function capitalized(s: BondSeries): (number | null)[] {
  const out: (number | null)[] = [0];
  for (let k = 0; k < periodsOf(s.type); k++) {
    const before = out[k]!;
    const rate = s.rates[k];
    out.push(
      before === null || rate == null ? null : before + periodInterest(s, BOND_NOMINAL + before, rate),
    );
  }
  return out;
}

/**
 * Value of one bond on `day`. A period without a known rate adds no interest, so the value never shows a number
 * nobody published.
 */
export function bondValue(s: BondSeries, purchase: string, day: string): BondValue | null {
  if (day < purchase) return null;
  const days = periodDays(s, purchase);
  const periods = periodsOf(s.type);
  const capitalizing = TYPES[s.type].capitalized;
  const caps = capitalizing ? capitalized(s) : [];
  const known = (k: number): number => {
    for (let i = k; ; i--) {
      const cap = caps[i]!;
      if (cap !== null) return cap;
    }
  };
  const priced = (interest: number) => grosz(BOND_NOMINAL + grosz(interest));
  if (day >= days[periods]!) {
    if (!capitalizing)
      return {
        value: BOND_NOMINAL,
        period: periods + 1,
        rate: null,
        matured: s.rates[periods - 1] != null,
      };
    return {
      value: priced(known(periods)),
      period: periods + 1,
      rate: null,
      matured: caps[periods] !== null,
    };
  }
  let k = 0;
  while (days[k + 1]! <= day) k++;
  const rate = s.rates[k] ?? null;
  const base = capitalizing ? caps[k]! : 0;
  if (base === null || rate === null)
    return { value: priced(capitalizing ? known(k) : 0), period: k + 1, rate: null, matured: false };
  // OTS owe interest on the day of redemption alone; their table is an empty page.
  const passed =
    TYPES[s.type].period === 3 ? 0 : daysBetween(days[k]!, day) / daysBetween(days[k]!, days[k + 1]!);
  return {
    value: priced(base + periodInterest(s, BOND_NOMINAL + base, rate) * passed),
    period: k + 1,
    rate,
    matured: false,
  };
}

/** Day the bond bought on `purchase` is redeemed. */
const maturityOf = (s: BondSeries, purchase: string) => periodDays(s, purchase).at(-1)!;

/** An early redemption may be asked for from the 7th day after the purchase to the 20th before the redemption. */
const EARLY = { after: 7, before: 20 };
/**
 * What the state pays for one bond redeemed early on `day`, before tax, and the fee already taken from it. The fee
 * never takes more than the interest, but with interest paid out after every period only in the first one. Null when
 * it is too early, too late, or the fee of the series is not known.
 */
export function earlyRedemption(s: BondSeries, purchase: string, day: string) {
  if (day < addDays(purchase, EARLY.after) || day > addDays(maturityOf(s, purchase), -EARLY.before))
    return null;
  const { value, period, rate } = bondValue(s, purchase, day)!;
  if (s.type === 'OTS') return { price: BOND_NOMINAL, fee: 0 };
  const fee = FEES[s.type].find(([from]) => s.firstDay >= from)?.[1];
  if (fee === undefined || rate === null) return null;
  const least = TYPES[s.type].capitalized || period === 1 ? BOND_NOMINAL : 0;
  const price = Math.max(least, grosz(value - fee));
  return { price, fee: grosz(value - price) };
}

/** What the bond pays per piece: interest of finished periods, unless it is added to the bond, and the redemption. Only known amounts. */
export function bondPayments(
  s: BondSeries,
  purchase: string,
  to: string,
): { date: string; kind: 'interest' | 'redemption'; amount: number }[] {
  const days = periodDays(s, purchase);
  const periods = periodsOf(s.type);
  const out: { date: string; kind: 'interest' | 'redemption'; amount: number }[] = [];
  if (!TYPES[s.type].capitalized) {
    for (let k = 0; k < periods; k++) {
      const rate = s.rates[k];
      const paid = days[k + 1]!;
      if (rate == null || paid > to) break;
      out.push({ date: paid, kind: 'interest', amount: grosz(periodInterest(s, BOND_NOMINAL, rate)) });
    }
  }
  const last = days[periods]!;
  const end = bondValue(s, purchase, last);
  if (last <= to && end?.matured) out.push({ date: last, kind: 'redemption', amount: end.value });
  return out;
}

/** Daily values of one bond from the purchase up to `to` or the redemption, whichever is first. */
export function bondPrices(s: BondSeries, purchase: string, to: string): { date: string; close: number }[] {
  const end = maturityOf(s, purchase);
  const last = to < end ? to : end;
  const out: { date: string; close: number }[] = [];
  for (let d = purchase; d <= last; d = addDays(d, 1))
    out.push({ date: d, close: bondValue(s, purchase, d)!.value });
  return out;
}

const plDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Name shown for a holding, e.g. "EDO0534, zakup 15.05.2024". */
export const bondName = (b: { series: BondSeries; purchase: string }) =>
  tr('investments.bondName', { series: b.series.series, purchase: plDate(b.purchase) });

/**
 * Interest paid out and the redemption of one bond holding, as operations of the accounts that held
 * it on each day. Ids are negative so they never meet a stored operation.
 */
export function bondOps(
  ops: EngineOp[],
  instrumentId: number,
  bond: { series: BondSeries; purchase: string },
  to: string,
  firstId: number,
): EngineOp[] {
  const own = ops.filter((o) => o.instrumentId === instrumentId && (o.type === 'buy' || o.type === 'sell'));
  const accounts = [...new Set(own.map((o) => o.accountId))];
  const out: EngineOp[] = [];
  let id = firstId;
  for (const p of bondPayments(bond.series, bond.purchase, to)) {
    for (const accountId of accounts) {
      const held = own
        .filter((o) => o.accountId === accountId && o.date <= p.date)
        .reduce((s, o) => s + (o.type === 'buy' ? 1 : -1) * (o.quantity ?? 0), 0);
      if (held <= 1e-9) continue;
      const amount = grosz(held * p.amount);
      const redemption = p.kind === 'redemption';
      out.push({
        id: id--,
        accountId,
        instrumentId,
        type: redemption ? 'sell' : 'interest',
        date: p.date,
        // After the day's own operations, so a sale on that day is counted first.
        time: `${p.date}T23:59:59`,
        quantity: redemption ? held : null,
        price: redemption ? p.amount : null,
        amount,
        currency: 'PLN',
        priceCurrency: 'PLN',
        fxRate: 1,
        fxSource: 'account',
        redemption,
      });
    }
  }
  return out;
}

/** What the holdings table shows about a bond on `day`; null for any other instrument. */
export function bondInfo(symbol: string, day: string) {
  const b = parseBondSymbol(symbol);
  if (!b) return null;
  const now = bondValue(b.series, b.purchase, day < b.purchase ? b.purchase : day)!;
  const { period, label } = TYPES[b.series.type];
  const periods = periodsOf(b.series.type);
  return {
    series: b.series.series,
    type: b.series.type,
    label,
    purchase: b.purchase,
    maturity: maturityOf(b.series, b.purchase),
    period: Math.min(now.period, periods),
    periods,
    /** Months in one period. */
    every: period,
    rate: now.rate,
    matured: now.matured,
    /** What it would give today, after the fee and before tax. */
    early: earlyRedemption(b.series, b.purchase, day),
  };
}
