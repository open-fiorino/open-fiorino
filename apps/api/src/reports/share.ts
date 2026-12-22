/**
 * Numbers of the net wealth card, from the points of `netWorth`, counted on the server so that a card in percent
 * carries no amounts. The rules are in `docs/decisions.md`.
 */
import { fromGrosze, grosze, round } from '../common/money.js';
import type { NetPoint } from './engine.js';

/** Net wealth at the start must be at least this part of savings and investments, or its percent says nothing. */
export const SENSIBLE_SHARE = 0.1;

/** `net`: the change of net wealth; `loan`: how much of the loans is gone, when a percent of net wealth means nothing. */
export type WealthKind = 'net' | 'loan';

/** What the card tells for these points; null when neither a percent of net wealth nor a loan makes sense. */
export function wealthKind(points: NetPoint[]): WealthKind | null {
  const from = points.findIndex((p) => p.net !== null);
  if (from < 0 || from === points.length - 1) return null;
  const a = points[from]!;
  if (a.net! > 0 && a.net! >= SENSIBLE_SHARE * a.total!) return 'net';
  return a.debt > 0 ? 'loan' : null;
}

/**
 * The card: the change since the first point with every balance known, as a share of the net wealth (or of the
 * loans) then and in money, for the whole stretch and at the end of each month of the year after the start.
 * `months` has twelve places from January; null before the start.
 */
export function wealthCard(points: NetPoint[]) {
  const kind = wealthKind(points);
  if (!kind) return null;
  const from = points.findIndex((p) => p.net !== null);
  const a = points[from]!;
  const b = points.at(-1)!;
  const base = kind === 'net' ? grosze(a.net!) : grosze(a.debt);
  const moved = (p: NetPoint) =>
    kind === 'net' ? grosze(p.net!) - grosze(a.net!) : grosze(a.debt) - grosze(p.debt);
  const months: (number | null)[] = Array.from({ length: 12 }, () => null);
  const amounts: (number | null)[] = Array.from({ length: 12 }, () => null);
  for (let i = Math.max(1, from + 1); i < points.length; i++) {
    const m = Number(points[i]!.date.slice(5, 7)) - 1;
    months[m] = round(moved(points[i]!) / base, 6);
    amounts[m] = fromGrosze(moved(points[i]!));
  }
  const loans = points.some((p) => p.debt > 0);
  const owned = b.total!;
  return {
    kind,
    start: a.date,
    end: b.date,
    change: round(moved(b) / base, 6),
    months,
    /** Part of savings and investments that is invested; null when the savings are below zero. */
    invested: owned > 0 && b.bank! >= 0 ? round(b.investments / owned, 4) : null,
    /** Left of the loans for each 100 zł of savings and investments; null without loans. */
    perHundred: loans && owned > 0 ? round((b.debt / owned) * 100, 2) : null,
    loans,
    amounts: {
      change: fromGrosze(moved(b)),
      months: amounts,
      /** Net wealth or the loans at the start, which the change is a share of. */
      base: fromGrosze(base),
      total: owned,
      debt: b.debt,
    },
  };
}
