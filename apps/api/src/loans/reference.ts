import { addDays, addMonths } from '../common/dates.js';

/** The reference rate of the National Bank of Poland beside a loan whose rate follows the market. Pure. */
export interface Reference {
  since: string;
  rate: number;
}
interface Terms {
  rateType: 'fixed' | 'periodic' | 'variable';
  fixedUntil: string | null;
  firstDue: string;
}

/** The day the loan was given out, as the schedule assumes. */
export const startOf = (l: Pick<Terms, 'firstDue'>) => addMonths(l.firstDue, -1);

/** The rate that applied on a day; `list` from the oldest. */
export const rateOn = (list: Reference[], day: string) => list.findLast((r) => r.since <= day)?.rate ?? null;

/**
 * A change of the reference rate that the loan may have followed already, though nobody recorded it: after the last
 * recorded rate, within the time the loan has a variable one. Several changes are one, from the first to the last.
 */
export function unrecorded(
  l: Terms,
  recorded: string[],
  list: Reference[],
  today: string,
): { since: string; from: number; to: number } | null {
  if (l.rateType === 'fixed') return null;
  const variable = l.rateType === 'variable' ? startOf(l) : addDays(l.fixedUntil!, 1);
  if (variable > today) return null;
  const last = recorded.filter((d) => d <= today && d > variable).reduce((a, b) => (b > a ? b : a), variable);
  const newest = list.findLast((r) => r.since <= today);
  const from = rateOn(list, last);
  if (!newest || from === null || newest.since <= last || newest.rate === from) return null;
  return { since: newest.since, from, to: newest.rate };
}
