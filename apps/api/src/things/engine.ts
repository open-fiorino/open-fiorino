/** Value of a home, a car or another thing on a day: pure functions, money in zloty. */
import { daysBetween } from '../common/dates.js';
import { round2 } from '../common/money.js';

export const THING_KINDS = ['home', 'car', 'other'] as const;
export type ThingKind = (typeof THING_KINDS)[number];

export interface ThingValue {
  date: string;
  value: number;
}

export interface ThingTerms {
  kind: ThingKind;
  boughtOn: string;
  price: number;
  soldOn: string | null;
  /** Values typed after the purchase, in any order. */
  values: ThingValue[];
}

/** One quarter of the index of prices of existing dwellings, as `2026-Q2`. */
export interface IndexQuarter {
  quarter: string;
  value: number;
}

export interface Worth {
  value: number;
  /** The newest quarter of the index the value was carried with; null for a typed value or a thing without index. */
  estimate: string | null;
}

/** `2026-05-14` is in `2026-Q2`. */
export const quarterOf = (day: string) => `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

/**
 * The index of the quarter of `day`, else of the newest one published before it, else the first one (a day before
 * the index began); null without any. `index` is sorted by quarter.
 */
export function indexOn(index: readonly IndexQuarter[], day: string): IndexQuarter | null {
  const q = quarterOf(day);
  return index.findLast((i) => i.quarter <= q) ?? index[0] ?? null;
}

/** The purchase and the typed values while the thing is held, oldest first; a typed value wins over the price. */
function pointsOf(t: ThingTerms): ThingValue[] {
  const kept = t.values.filter((v) => v.date >= t.boughtOn && (t.soldOn === null || v.date < t.soldOn));
  const first = kept.some((v) => v.date === t.boughtOn) ? [] : [{ date: t.boughtOn, value: t.price }];
  return [...first, ...kept].toSorted((a, b) => a.date.localeCompare(b.date));
}

/**
 * What the thing is worth at the end of `day`; null before the purchase and from the day of the sale. Typed values
 * are the truth. A home follows the index from the last one, and between two of them the index is bent to meet the
 * next one; other things move in a straight line between values and stay flat after the last.
 */
export function worthOn(t: ThingTerms, index: readonly IndexQuarter[], day: string): Worth | null {
  if (day < t.boughtOn || (t.soldOn !== null && day >= t.soldOn)) return null;
  const points = pointsOf(t);
  const prev = points.findLast((p) => p.date <= day)!;
  const next = points.find((p) => p.date > day);
  if (prev.date === day) return { value: prev.value, estimate: null };
  const share = next ? daysBetween(prev.date, day) / daysBetween(prev.date, next.date) : 0;
  const from = t.kind === 'home' ? indexOn(index, prev.date) : null;
  if (!from) {
    const value = next ? prev.value + (next.value - prev.value) * share : prev.value;
    return { value: round2(value), estimate: null };
  }
  const at = indexOn(index, day)!;
  const grown = (prev.value * at.value) / from.value;
  if (!next) return { value: round2(grown), estimate: at.quarter };
  const expected = (prev.value * indexOn(index, next.date)!.value) / from.value;
  const bend = expected === 0 ? 1 : 1 + (next.value / expected - 1) * share;
  const value = expected === 0 ? next.value * share : grown * bend;
  return { value: round2(value), estimate: at.quarter };
}

/** The sum of what the things are worth on `day`, and the newest quarter of the index any of them was carried with. */
export function worthOfAll(
  things: readonly ThingTerms[],
  index: readonly IndexQuarter[],
  day: string,
): Worth {
  let grosze = 0;
  let estimate: string | null = null;
  for (const t of things) {
    const w = worthOn(t, index, day);
    if (!w) continue;
    grosze += Math.round(w.value * 100);
    if (w.estimate && (estimate === null || w.estimate > estimate)) estimate = w.estimate;
  }
  return { value: grosze / 100, estimate };
}

interface EurostatData {
  id?: string[];
  size?: number[];
  value?: Record<string, number>;
  dimension?: Record<string, { category?: { index?: Record<string, number> } }>;
}

/** Quarters of a Eurostat answer for one series, oldest first; anything else in it is refused. */
export function houseIndexIn(body: EurostatData | null): IndexQuarter[] {
  const time = body?.dimension?.['time']?.category?.index;
  const values = body?.value;
  const single = Array.isArray(body?.size) && body.size.slice(0, -1).every((n) => n === 1);
  if (!time || !values || !single) throw new Error('Eurostat: no house prices');
  const out = Object.entries(time)
    .map(([quarter, i]) => ({ quarter, value: values[String(i)] }))
    .filter(
      (q): q is IndexQuarter =>
        /^\d{4}-Q[1-4]$/.test(q.quarter) && typeof q.value === 'number' && q.value > 0,
    )
    .toSorted((a, b) => a.quarter.localeCompare(b.quarter));
  if (!out.length) throw new Error('Eurostat: no house prices');
  return out;
}
