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
