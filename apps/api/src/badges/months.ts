import { monthRange, shiftMonth } from '../common/dates.js';

/** Months as `YYYY-MM`. */
export const monthOf = (day: string) => day.slice(0, 7);
export const lastDay = (month: string) => monthRange(month).to;
/** From `a` to `b`, both included. */
export function monthsBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let m = a; m <= b; m = shiftMonth(m, 1)) out.push(m);
  return out;
}
/** The first month that ends `n` in a row with `is`; null when there is none. */
export function inARow(months: string[], n: number, is: (month: string) => boolean): string | null {
  let run = 0;
  let before = '';
  for (const m of months) {
    run = is(m) ? (before && shiftMonth(before, 1) === m ? run + 1 : 1) : 0;
    before = m;
    if (run === n) return m;
  }
  return null;
}
