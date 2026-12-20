import { addMonths } from '../envelopes/engine.js';
import { BADGES, type BadgeId, CREST, POINTS_A_MONTH } from './catalogue.js';

/** Points, the crest and streaks. Pure: no database, no clock. */

/** A badge earned on a day of the data. */
export interface Earned {
  badge: BadgeId;
  level: number;
  on: string;
}

/** The first day each level was reached; `days` in the order of levels, null: not reached. */
export const levels = (badge: BadgeId, days: (string | null | undefined)[]): Earned[] =>
  days.flatMap((on, i) => (on ? [{ badge, level: i + 1, on }] : []));
export const once = (badge: BadgeId, on: string | null | undefined): Earned[] => levels(badge, [on]);

export const pointsOf = (badge: BadgeId, level: number): number => BADGES[badge].points[level - 1] ?? 0;

/** The crest of so many points: its level, where that level starts and where the next one does. */
export function crestOf(points: number): { level: number; from: number; next: number | null } {
  const level = CREST.filter((min) => points >= min).length;
  return { level, from: CREST[level - 1]!, next: CREST[level] ?? null };
}

/** All points of a person: own badges, those of the home earned with them there, and months of streaks. */
export const total = (awards: { badge: BadgeId; level: number }[], months: number): number =>
  awards.reduce((sum, a) => sum + pointsOf(a.badge, a.level), 0) + months * POINTS_A_MONTH;

/**
 * A streak out of its months with the habit (`YYYY-MM`): every month from the first one to the last finished one.
 * A month without it is a gap, which a later file may fill, and starts nothing anew; the present month never is.
 */
export function streakOf(done: string[], present: string) {
  const months = [...new Set(done)].sort();
  const last = addMonths(present, -1);
  const first = months[0];
  if (first === undefined || first > last) return { from: null, count: 0, missed: [] as number[], done: 0 };
  const has = new Set(months);
  const missed: number[] = [];
  let count = 0;
  for (let m = first; m <= last; m = addMonths(m, 1)) {
    if (!has.has(m)) missed.push(count);
    count++;
  }
  return { from: first, count, missed, done: count - missed.length };
}
