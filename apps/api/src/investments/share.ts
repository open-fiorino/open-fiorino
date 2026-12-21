/**
 * Numbers of the cards to share, counted on the server so that a card in percent carries no amounts. They repeat
 * the rates of `features/investments/returns.ts` in the web app for a series without inflation; the methods and
 * their sources are in `docs/returns.md`.
 */

/** The part of the series of `InvestmentsService.seriesOf` that the cards need. */
export interface CardSeries {
  dates: string[];
  value: number[];
  cost: number[];
  realized: number[];
  income: number[];
  bought: number[];
  stated: number[];
  market: { index: (number | null)[] | null } | null;
}

const valueAt = (s: CardSeries, i: number) => s.value[i]! - s.stated[i]!;
const paidIn = (s: CardSeries, i: number) => s.cost[i]! - s.stated[i]! - s.realized[i]! - s.income[i]!;

/** First day of the stretch that starts on `since`; the whole series without it. */
export function startOf(dates: string[], since?: string): number {
  if (!since) return 0;
  const i = dates.findIndex((d) => d >= since);
  return i < 0 ? Math.max(0, dates.length - 1) : i;
}

/** How many times the money at work grew on day `i`; null without any. */
function grew(s: CardSeries, i: number): number | null {
  const bought = s.bought[i]! - (i ? s.bought[i - 1]! : 0);
  const taken = bought - (paidIn(s, i) - (i ? paidIn(s, i - 1) : 0));
  const start = (i ? valueAt(s, i - 1) : 0) + bought;
  return start > 0.005 ? Math.max(0, valueAt(s, i) + taken) / start : null;
}

/**
 * Time-weighted return from the close of day `from` to each later day; from the first day it starts from nothing,
 * so that day counts too. The last one is the rate the app puts beside the market.
 */
export function timeWeightedLine(s: CardSeries, from: number): number[] {
  let growth = 1;
  const out: number[] = [];
  for (let i = from; i < s.dates.length; i++) {
    if (i > from || from === 0) growth *= grew(s, i) ?? 1;
    out.push(growth - 1);
  }
  return out;
}

/** Result since the start of the stretch, each day: value less own money put in since then. */
export function gainLine(s: CardSeries, from: number): number[] {
  const fresh = from === 0;
  const value0 = fresh ? 0 : valueAt(s, from);
  const paid0 = fresh ? 0 : paidIn(s, from);
  const out: number[] = [];
  for (let i = from; i < s.dates.length; i++) out.push(valueAt(s, i) - (value0 + paidIn(s, i) - paid0));
  return out;
}

/**
 * The market fund over the stretch: its own change (`line`, the time-weighted rate) and the result of the same
 * payments put into it (`gain`). Null while the fund has no price on the first day.
 */
export function marketLines(s: CardSeries, from: number) {
  const index = s.market?.index;
  const first = index?.[from];
  if (!index || !first) return null;
  const trades = (i: number) => s.cost[i]! - s.stated[i]! - s.realized[i]!;
  let paid = from === 0 ? trades(0) : valueAt(s, from);
  let units = paid / first;
  let price = first;
  const line: number[] = [];
  const gain: number[] = [];
  for (let i = from; i < s.dates.length; i++) {
    price = index[i] ?? price;
    const flow = i === from ? 0 : trades(i) - trades(i - 1);
    const moved = Math.max(-units, flow / price);
    units += moved;
    paid += moved * price;
    line.push(price / first - 1);
    gain.push(units * price - paid);
  }
  return { line, gain };
}

/** The calendar month with the highest time-weighted return, counted from the close of the month before. */
export function bestMonth(dates: string[], line: number[]): { month: string; rate: number } | null {
  let best: { month: string; rate: number } | null = null;
  let base = 1;
  for (let i = 0; i < dates.length; i++) {
    const last = i === dates.length - 1 || dates[i + 1]!.slice(0, 7) !== dates[i]!.slice(0, 7);
    if (!last) continue;
    const end = 1 + line[i]!;
    const rate = base > 0 ? end / base - 1 : 0;
    if (!best || rate > best.rate) best = { month: dates[i]!.slice(0, 7), rate };
    base = end;
  }
  return best;
}

/** Every `step`-th point and the last one, so a long history stays light; the shape of a line is kept. */
export function thin(length: number, most: number): number[] {
  if (length <= most) return Array.from({ length }, (_, i) => i);
  const step = (length - 1) / (most - 1);
  return Array.from({ length: most }, (_, i) => Math.round(i * step));
}

/** One month of the year card: its time-weighted rate and, with amounts, the change of the result. */
export interface YearMonth {
  month: string;
  rate: number;
  gain: number;
}

/**
 * The months of `year` that the series has days in: the rate of each from the close of the month before, the
 * rate of the year from the close of the year before (from the first day when the history starts in it), and
 * the change of the whole result as the results page counts it. Null when the series has no day in the year.
 */
export function yearOf(s: CardSeries & { trades: { date: string; type: string }[] }, year: string) {
  const first = s.dates.findIndex((d) => d.startsWith(year));
  if (first < 0) return null;
  let last = first;
  while (s.dates[last + 1]?.startsWith(year)) last++;
  const from = first > 0 ? first - 1 : 0;
  const line = timeWeightedLine(s, from);
  const growth = (i: number) => 1 + line[i - from]!;
  const profit = (i: number) => (i < 0 ? 0 : s.value[i]! - s.cost[i]! + s.realized[i]! + s.income[i]!);
  const months: YearMonth[] = [];
  for (let a = first; a <= last;) {
    let b = a;
    while (b < last && s.dates[b + 1]!.slice(0, 7) === s.dates[a]!.slice(0, 7)) b++;
    const base = a - 1 >= from ? growth(a - 1) : 1;
    months.push({
      month: s.dates[a]!.slice(0, 7),
      rate: base > 0 ? growth(b) / base - 1 : 0,
      gain: profit(b) - profit(a - 1),
    });
    a = b + 1;
  }
  const bought = new Set(
    s.trades.filter((t) => t.type === 'buy' && t.date.startsWith(year)).map((t) => t.date.slice(0, 7)),
  );
  return {
    from: s.dates[first]!,
    to: s.dates[last]!,
    rate: growth(last) - 1,
    gain: profit(last) - profit(first - 1),
    months,
    bought: months.filter((m) => bought.has(m.month)).length,
  };
}
