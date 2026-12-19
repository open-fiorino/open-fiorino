import { sumMoney } from '../common/money.js';
import type { Payout } from './engine.js';

export const COST_KINDS = [
  'commission',
  'life',
  'lowDeposit',
  'property',
  'job',
  'bridging',
  'valuation',
  'tranche',
  'other',
] as const;
/** `added`: to the principal, so interest grows on it; the others are paid beside the installments. */
export const COST_WAYS = ['added', 'once', 'monthly', 'yearly'] as const;

export interface Cost {
  kind: (typeof COST_KINDS)[number];
  amount: number;
  way: (typeof COST_WAYS)[number];
  /** The day it is added or paid, the first one for a cyclic cost. */
  date: string;
  /** Last day of a cyclic cost; null: to the end of the loan. */
  until: string | null;
}

/** What the engine takes: tranches with the costs added to the principal. Without tranches all came at once. */
export function payoutsOf(l: { payouts: Payout[]; costs: Cost[] }): Payout[] {
  if (!l.payouts.length) return [];
  return [
    ...l.payouts,
    ...l.costs.filter((c) => c.way === 'added').map(({ date, amount }) => ({ date, amount })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** How many times a cyclic cost is paid from its first day to `end`. */
function times(c: Cost, end: string): number {
  const last = c.until && c.until < end ? c.until : end;
  if (last < c.date) return 0;
  const [y1, m1, d1] = c.date.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = last.split('-').map(Number) as [number, number, number];
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  return (c.way === 'yearly' ? Math.floor(months / 12) : months) + 1;
}

export interface CostSums {
  /** In the principal already, so not on top of the installments. */
  added: number;
  /** Paid beside the installments to the end of the loan. */
  beside: number;
}

export function costSums(costs: Cost[], end: string | null): CostSums {
  return {
    added: sumMoney(costs.filter((c) => c.way === 'added').map((c) => c.amount)),
    beside: sumMoney(
      costs.flatMap((c) =>
        c.way === 'added' ? [] : [c.way === 'once' ? c.amount : c.amount * (end ? times(c, end) : 0)],
      ),
    ),
  };
}
