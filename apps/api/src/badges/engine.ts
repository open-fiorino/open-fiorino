import { shiftMonth } from '../common/dates.js';
import type { MomentId, RuleId } from './catalogue.js';

/** The crest and streaks. Pure: no database, no clock. */

/** A rule met or a moment that happened, on a day of the data. */
export interface Earned {
  badge: MomentId | RuleId;
  level: number;
  on: string;
}

/** The first day each level was reached; `days` in the order of levels, null: not reached. */
export const levels = (badge: Earned['badge'], days: (string | null | undefined)[]): Earned[] =>
  days.flatMap((on, i) => (on ? [{ badge, level: i + 1, on }] : []));
export const once = (badge: Earned['badge'], on: string | null | undefined): Earned[] => levels(badge, [on]);

/** The level of the crest: one more than the rules ever met, so it starts at 1 and ends at 6. */
export const crestLevel = (rulesMet: number): number => rulesMet + 1;

/**
 * A streak out of its months with the habit (`YYYY-MM`): every month from the first one to the last finished one.
 * A month without it is a gap, which a later file may fill, and starts nothing anew; the present month never is.
 */
export function streakOf(done: string[], present: string) {
  const months = [...new Set(done)].sort();
  const last = shiftMonth(present, -1);
  const first = months[0];
  if (first === undefined || first > last) return { from: null, count: 0, missed: [] as number[], done: 0 };
  const has = new Set(months);
  const missed: number[] = [];
  let count = 0;
  for (let m = first; m <= last; m = shiftMonth(m, 1)) {
    if (!has.has(m)) missed.push(count);
    count++;
  }
  return { from: first, count, missed, done: count - missed.length };
}
