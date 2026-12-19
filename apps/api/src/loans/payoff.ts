/** Paying several loans off with some extra money every month. Pure; inside everything is whole grosze. */
import { fromGrosze, grosze } from '../common/money.js';
import { type Fee, type Installment, type LoanKind, overpaymentFee } from './engine.js';

export interface Debt {
  id: number;
  kind: LoanKind;
  /** Left to repay today. */
  balance: number;
  /** Installments still to come, as the schedule has them. */
  rows: Installment[];
  fee: Fee | null;
}

/** `avalanche`: the highest rate first. `snowball`: the smallest balance first. */
export type Order = 'avalanche' | 'snowball';

export interface PayoffPlan {
  /** Month of the last installment; null when there is nothing to repay. */
  end: string | null;
  months: number;
  interest: number;
  /** What the banks charge for the overpayments. */
  fees: number;
  /** Everything left to repay after each month. */
  balance: { month: string; total: number }[];
  /** Month each loan ends, in the order they end. */
  loans: { id: number; end: string }[];
}

const monthOf = (iso: string) => iso.slice(0, 7);
const nextMonth = (m: string) => {
  const [y, n] = m.split('-').map(Number) as [number, number];
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`;
};

/**
 * Month by month: each loan gets its installment, then `extra` and the installments of loans already repaid go
 * to the first loan in `order`. Overpayments shorten the loan: an equal installment stays as in the schedule, a
 * decreasing one keeps its principal. Without `order` nothing is overpaid, so the result is the schedules.
 */
export function payoff(debts: Debt[], extra = 0, order: Order | null = null): PayoffPlan {
  const live = debts
    .filter((d) => d.balance > 0 && d.rows.length > 0)
    .map((d) => ({
      ...d,
      left: grosze(d.balance),
      byMonth: new Map(d.rows.map((r) => [monthOf(r.date), r])),
      last: d.rows.at(-1)!,
      payment: 0,
      rate: d.rows[0]!.rate,
    }));
  const out: PayoffPlan = { end: null, months: 0, interest: 0, fees: 0, balance: [], loans: [] };
  if (!live.length) return out;
  let month = live.map((d) => monthOf(d.rows[0]!.date)).sort()[0]!;
  let interest = 0;
  let fees = 0;
  let freed = 0;
  while (live.some((d) => d.left > 0)) {
    let pool = order ? grosze(extra) + freed : 0;
    const open = live.filter((d) => d.left > 0);
    for (const d of open) {
      const row = d.byMonth.get(month);
      if (!row) continue;
      const cost = Math.round((d.left * row.rate) / 1200);
      const planned = d.kind === 'equal' ? grosze(row.payment) : grosze(row.principal) + cost;
      const principal = row === d.last ? d.left : Math.min(d.left, Math.max(0, planned - cost));
      interest += cost;
      d.left -= principal;
      d.rate = row.rate;
      d.payment = planned;
    }
    if (order) {
      const queue = open
        .filter((d) => d.left > 0)
        .sort((a, b) => (order === 'avalanche' ? b.rate - a.rate : 0) || a.left - b.left || a.id - b.id);
      for (const d of queue) {
        const paid = Math.min(pool, d.left);
        if (paid <= 0) break;
        pool -= paid;
        d.left -= paid;
        fees += grosze(overpaymentFee(d.fee, `${month}-28`, fromGrosze(paid)));
      }
    }
    for (const d of open) {
      if (d.left > 0) continue;
      freed += d.payment;
      out.loans.push({ id: d.id, end: month });
    }
    out.balance.push({ month, total: fromGrosze(live.reduce((s, d) => s + d.left, 0)) });
    out.end = month;
    month = nextMonth(month);
  }
  return { ...out, months: out.balance.length, interest: fromGrosze(interest), fees: fromGrosze(fees) };
}
