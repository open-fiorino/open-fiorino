/** Milliseconds in a day. */
export const DAY_MS = 86_400_000;
/** Today as `YYYY-MM-DD` (UTC). */
export const today = () => new Date().toISOString().slice(0, 10);
/** This month as `YYYY-MM` (UTC). */
export const thisMonth = () => today().slice(0, 7);
/** This year (UTC). */
export const thisYear = () => new Date().getUTCFullYear();
/** The ISO day `n` days after `iso` (before it when `n` is negative). */
export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * DAY_MS).toISOString().slice(0, 10);
/** Whole days from `a` to `b`, positive when `b` is later. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
const pad = (n: number) => String(n).padStart(2, '0');
/** Last day of a month (1–12) as `YYYY-MM-DD`. */
export const monthEnd = (year: number, month: number) =>
  `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;

/** The same day `n` months later; the 31st becomes the last day of a shorter month. */
export function addMonths(day: string, n: number): string {
  const month = shiftMonth(day.slice(0, 7), n);
  const last = monthRange(month).to;
  const same = `${month}${day.slice(7)}`;
  return same < last ? same : last;
}
/** `2026-12` and -1: `2026-11`. */
export function shiftMonth(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${pad((i % 12) + 1)}`;
}
/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: monthEnd(Number(month.slice(0, 4)), Number(month.slice(5, 7))) };
}
