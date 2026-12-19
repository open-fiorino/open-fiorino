import type { Series } from './model';

/**
 * Rates of return for any stretch of the series. Pure; the methods and their sources are in
 * `docs/returns.md`. A stretch starts from the close of day `from`; from the first day it starts from
 * nothing, so the first purchase is new money.
 */
export interface RangeResult {
  /** Result since the start of the stretch, for each of its days. */
  gain: number[];
  /** Own money at work so far: the value at the start and the most that was added on top of it. */
  capital: number[];
}

const levelAt = (s: Series, i: number) => s.level?.[i] ?? 1;
const valueAt = (s: Series, i: number) => s.value[i]! - s.stated[i]!;
/** Money paid in less money taken out so far, in the prices of the first day of the index. */
const paidIn = (s: Series, i: number) =>
  (s.cost[i]! - s.stated[i]! - s.realized[i]! - s.income[i]!) / levelAt(s, i);

/**
 * Gain and own money. Money from a sale or a dividend that goes into the next purchase is not new money, so
 * the base is the highest net payment, not the sum of purchases. After inflation both are in the prices of
 * each day.
 */
export function rangeResult(s: Series, from: number, to = s.dates.length): RangeResult {
  const fresh = from === 0;
  const value0 = fresh ? 0 : valueAt(s, from) / levelAt(s, from);
  const paid0 = fresh ? 0 : paidIn(s, from);
  const out: RangeResult = { gain: [], capital: [] };
  let added = 0;
  for (let i = from; i < to; i++) {
    const net = paidIn(s, i) - paid0;
    added = Math.max(added, net);
    const level = levelAt(s, i);
    out.gain.push(valueAt(s, i) - (value0 + net) * level);
    out.capital.push((value0 + added) * level);
  }
  return out;
}

export const shareOf = (gain: number, capital: number) => (capital > 0.005 ? gain / capital : 0);

/**
 * Time-weighted return of the stretch: daily returns linked, with purchases at the start of a day and money
 * from sales and dividends at its end. Payments do not move it, so it is the one to put beside the market.
 */
export function timeWeighted(s: Series, from: number, to = s.dates.length): number {
  let growth = 1;
  for (let i = from === 0 ? 0 : from + 1; i < to; i++) {
    const level = levelAt(s, i);
    const boughtBefore = i ? s.bought[i - 1]! / levelAt(s, i - 1) : 0;
    const paidBefore = i ? paidIn(s, i - 1) : 0;
    const bought = (s.bought[i]! / level - boughtBefore) * level;
    const taken = bought - (paidIn(s, i) - paidBefore) * level;
    const start = (i ? valueAt(s, i - 1) : 0) + bought;
    if (start > 0.005) growth *= Math.max(0, valueAt(s, i) + taken) / start;
  }
  const start = from === 0 ? 0 : from;
  return growth / (levelAt(s, to - 1) / levelAt(s, start)) - 1;
}

/**
 * The market in the same stretch: the value at its start goes into the fund, then every purchase buys the
 * fund and every sale sells it for the same money while there is any left. null while the fund has no price.
 */
export function marketResult(
  s: Series,
  from: number,
  to = s.dates.length,
): { gain: number[]; rate: number } | null {
  const index = s.market?.index;
  const first = index?.[from];
  if (!index || !first) return null;
  const trades = (i: number) => s.cost[i]! - s.stated[i]! - s.realized[i]!;
  let paid = from === 0 ? trades(0) : valueAt(s, from);
  let units = paid / first;
  const gain: number[] = [];
  for (let i = from; i < to; i++) {
    const price = index[i]!;
    const flow = i === from ? 0 : trades(i) - trades(i - 1);
    const moved = Math.max(-units, flow / price);
    units += moved;
    paid += moved * price;
    gain.push(units * price - paid);
  }
  return { gain, rate: index[to - 1]! / first - 1 };
}
