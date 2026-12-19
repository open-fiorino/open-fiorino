import type { EngineOp } from './engine.js';
import { BOND_RATES } from './bond-rates.js';

/**
 * Polish retail treasury bonds valued the way the Ministry of Finance interest tables do. Pure: no
 * database, no clock. How it works and its limits: docs/bonds.md.
 */
export const BOND_TYPES = {
  EDO: { years: 10, capitalized: true, label: '10-letnie, kapitalizacja roczna', margin: 'inflacja + marża' },
  COI: { years: 4, capitalized: false, label: '4-letnie, odsetki co rok', margin: 'inflacja + marża' },
} as const;
export type BondType = keyof typeof BOND_TYPES;

/** Price of one bond on the day of purchase; a bond bought for an older one (zamiana) is cheaper. */
export const BOND_NOMINAL = 100;

export interface BondSeries {
  series: string;
  type: BondType;
  /** First and last day of the month the series was sold in. */
  firstDay: string;
  lastDay: string;
  /** Yearly rate of each interest period in percent, from the tables; missing: not published here. */
  rates: (number | null)[];
}

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(ms(d) + n * DAY);
const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
const addYears = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
/** Rounds to the grosz the way the tables do, half up. */
const grosz = (x: number) => Math.round(x * 100 + 1e-9) / 100;

/** `EDO0534`: ten-year bonds maturing in May 2034, so sold in May 2024. Null for anything else. */
export function bondSeries(name: string): BondSeries | null {
  const m = /^(EDO|COI)(0[1-9]|1[0-2])(\d{2})$/.exec(name.trim().toUpperCase());
  if (!m) return null;
  const type = m[1] as BondType;
  const year = 2000 + Number(m[3]) - BOND_TYPES[type].years;
  const firstDay = `${year}-${m[2]}-01`;
  const next = new Date(Date.UTC(year, Number(m[2]), 1)).getTime();
  const lastDay = iso(next - DAY);
  const series = m[0];
  const rates = BOND_RATES[series] ?? [];
  return { series, type, firstDay, lastDay, rates: [...rates] };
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

/** Anniversaries of the bond bought on the first day of sale; index 0 is that day. */
const anniversaries = (s: BondSeries) =>
  Array.from({ length: BOND_TYPES[s.type].years + 1 }, (_, k) => addYears(s.firstDay, k));

/**
 * Interest already added to the price at the start of each period (EDO), per one bond, not rounded:
 * the tables compound the exact amount. Null from the first period whose rate is unknown.
 */
function capitalized(s: BondSeries): (number | null)[] {
  const out: (number | null)[] = [0];
  for (let k = 0; k < BOND_TYPES[s.type].years; k++) {
    const before = out[k];
    const rate = s.rates[k];
    out.push(
      before === null || rate == null ? null : (BOND_NOMINAL + before) * (1 + rate / 100) - BOND_NOMINAL,
    );
  }
  return out;
}

/**
 * Value of one bond on `day`. The tables are for a bond bought on the first day of sale; a later
 * purchase moves them by the days between, as the note under each table says. A period without a
 * known rate adds no interest, so the value never shows a number nobody published.
 */
export function bondValue(s: BondSeries, purchase: string, day: string): BondValue | null {
  if (day < purchase) return null;
  const at = addDays(day, -daysBetween(s.firstDay, purchase));
  const dates = anniversaries(s);
  const years = BOND_TYPES[s.type].years;
  const capitalizing = BOND_TYPES[s.type].capitalized;
  const caps = capitalizing ? capitalized(s) : [];
  const known = (k: number) => {
    let i = k;
    while (caps[i] === null) i--;
    return caps[i] ?? 0;
  };
  const priced = (interest: number) => BOND_NOMINAL + grosz(interest);
  if (at >= dates[years]) {
    if (!capitalizing)
      return { value: BOND_NOMINAL, period: years + 1, rate: null, matured: s.rates[years - 1] != null };
    return { value: priced(known(years)), period: years + 1, rate: null, matured: caps[years] !== null };
  }
  let k = 0;
  while (dates[k + 1] <= at) k++;
  const rate = s.rates[k] ?? null;
  const elapsed = daysBetween(dates[k], at);
  const length = daysBetween(dates[k], dates[k + 1]);
  const accrued = (capital: number) => (capital * rate! * elapsed) / (100 * length);
  if (!capitalizing) {
    return { value: priced(rate === null ? 0 : accrued(BOND_NOMINAL)), period: k + 1, rate, matured: false };
  }
  const base = caps[k];
  if (base === null || rate === null)
    return { value: priced(known(k)), period: k + 1, rate: null, matured: false };
  return { value: priced(base + accrued(BOND_NOMINAL + base)), period: k + 1, rate, matured: false };
}

/** Day the bond bought on `purchase` is redeemed. */
export const maturityOf = (s: BondSeries, purchase: string) => addYears(purchase, BOND_TYPES[s.type].years);

/** What the bond pays per piece: yearly interest (COI) and the redemption. Only known amounts. */
export function bondPayments(
  s: BondSeries,
  purchase: string,
  to: string,
): { date: string; kind: 'interest' | 'redemption'; amount: number }[] {
  const shift = daysBetween(s.firstDay, purchase);
  const dates = anniversaries(s).map((d) => addDays(d, shift));
  const years = BOND_TYPES[s.type].years;
  const out: { date: string; kind: 'interest' | 'redemption'; amount: number }[] = [];
  if (!BOND_TYPES[s.type].capitalized) {
    for (let k = 0; k < years; k++) {
      const rate = s.rates[k];
      if (rate == null || dates[k + 1] > to) break;
      out.push({ date: dates[k + 1], kind: 'interest', amount: grosz((BOND_NOMINAL * rate) / 100) });
    }
  }
  const end = bondValue(s, purchase, dates[years]);
  if (dates[years] <= to && end?.matured)
    out.push({ date: dates[years], kind: 'redemption', amount: end.value });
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
  `${b.series.series}, zakup ${plDate(b.purchase)}`;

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
  const years = BOND_TYPES[b.series.type].years;
  return {
    series: b.series.series,
    type: b.series.type,
    label: BOND_TYPES[b.series.type].label,
    purchase: b.purchase,
    maturity: maturityOf(b.series, b.purchase),
    period: Math.min(now.period, years),
    periods: years,
    rate: now.rate,
    matured: now.matured,
  };
}
