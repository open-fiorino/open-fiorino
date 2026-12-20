import { monthEnd } from '../common/dates.js';
import { addMonths } from '../envelopes/engine.js';

/** Months as `YYYY-MM`. */
export const monthOf = (day: string) => day.slice(0, 7);
export const lastDay = (month: string) => monthEnd(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
/** From `a` to `b`, both included. */
export function monthsBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m);
  return out;
}
/** The day `n` years later; 29 February becomes 28. */
export function addYears(day: string, n: number): string {
  const y = Number(day.slice(0, 4)) + n;
  const end = monthEnd(y, Number(day.slice(5, 7)));
  const same = `${y}${day.slice(4)}`;
  return same > end ? end : same;
}
/** The first month that ends `n` in a row with `is`; null when there is none. */
export function inARow(months: string[], n: number, is: (month: string) => boolean): string | null {
  let run = 0;
  let before = '';
  for (const m of months) {
    run = is(m) ? (before && addMonths(before, 1) === m ? run + 1 : 1) : 0;
    before = m;
    if (run === n) return m;
  }
  return null;
}
