/** When a daily close reaches the price of an alert. Pure; described in `docs/reminders.md`. */
export type Direction = 'above' | 'below';
export interface Limit {
  direction: Direction;
  price: number;
  /** The day the alert was made; only later closes count. */
  made: string;
}
interface Close {
  date: string;
  close: number;
}

/** At or past the price; a hair of rounding between a close and what the person typed does not matter. */
export const past = (direction: Direction, close: number, price: number) =>
  direction === 'above' ? close >= price - 1e-9 : close <= price + 1e-9;

/** The price for one share of today: after a split of 1 into 10 a tenth of what was typed, as closes are adjusted. */
export function priceNow(a: Limit, splits: { date: string; ratio: number }[]): number {
  const factor = splits.filter((s) => s.date > a.made).reduce((f, s) => f * s.ratio, 1);
  return Math.round((a.price / factor) * 1e4) / 1e4;
}

/** The first close after the day of making that is at or past the price; `closes` from the oldest. */
export function firedBy(a: Limit, closes: Close[], splits: { date: string; ratio: number }[]): Close | null {
  const price = priceNow(a, splits);
  return closes.find((c) => c.date > a.made && past(a.direction, c.close, price)) ?? null;
}
