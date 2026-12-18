/** Loan schedule month by month. Money in and out in zloty; inside everything is whole grosze. */

export type LoanKind = 'equal' | 'decreasing';
export type OverpaymentEffect = 'shorter' | 'lower';

export interface LoanTerms {
  amount: number;
  /** Day of the first installment; the next ones fall on the same day of later months. */
  firstDue: string;
  months: number;
  /** Yearly interest in percent. */
  rate: number;
  kind: LoanKind;
}

export type LoanEvent =
  | { type: 'rate'; date: string; rate: number }
  | { type: 'overpayment'; date: string; amount: number; effect: OverpaymentEffect };

export interface Installment {
  n: number;
  date: string;
  rate: number;
  payment: number;
  interest: number;
  principal: number;
  /** Paid after this installment and before the next one. */
  overpayment: number;
  /** Left to repay after this installment and its overpayment. */
  balance: number;
}

const MAX_MONTHS = 1200;
const zl = (grosze: number) => grosze / 100;
const gr = (zloty: number) => Math.round(zloty * 100);

/** Same day `k` months later; the 31st becomes the last day of a shorter month. */
export function addMonths(iso: string, k: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + k;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Equal installment that repays `balance` in `count` months (annuity formula). */
export function annuity(balance: number, monthlyRate: number, count: number): number {
  if (monthlyRate === 0) return balance / count;
  return (balance * monthlyRate) / (1 - (1 + monthlyRate) ** -count);
}

/** How many installments of `payment` repay `balance`. */
function monthsFor(balance: number, monthlyRate: number, payment: number): number {
  const n =
    monthlyRate === 0
      ? balance / payment
      : -Math.log(1 - (balance * monthlyRate) / payment) / Math.log(1 + monthlyRate);
  return Math.max(1, Math.ceil(n - 1e-9));
}

/**
 * Every installment until the balance is zero. A rate change counts from the first installment on or
 * after its date; an overpayment lowers the balance right after the last installment before it.
 */
export function schedule(terms: LoanTerms, events: LoanEvent[] = []): Installment[] {
  const pending = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const rows: Installment[] = [];
  let balance = gr(terms.amount);
  let rate = terms.rate;
  let left = terms.months;
  let payment = 0;
  let part = 0;
  const monthly = () => rate / 100 / 12;
  const plan = () => {
    if (terms.kind === 'equal') payment = Math.round(annuity(balance, monthly(), left));
    else part = Math.max(1, Math.round(balance / left));
  };
  const take = (type: LoanEvent['type'], when: (date: string) => boolean) => {
    const out: LoanEvent[] = [];
    for (let i = 0; i < pending.length; i++) {
      if (pending[i].type === type && when(pending[i].date)) out.push(...pending.splice(i--, 1));
    }
    return out;
  };
  plan();

  for (let n = 1; balance > 0 && n <= MAX_MONTHS; n++) {
    const date = addMonths(terms.firstDue, n - 1);
    const changes = take('rate', (d) => d <= date);
    if (changes.length) {
      rate = (changes[changes.length - 1] as { rate: number }).rate;
      plan();
    }
    const interest = Math.round(balance * monthly());
    let principal = terms.kind === 'equal' ? Math.max(0, payment - interest) : part;
    if (left <= 1 || principal > balance) principal = balance;
    balance -= principal;
    left = Math.max(1, left - 1);

    let extra = 0;
    const until = addMonths(terms.firstDue, n);
    const paid = take('overpayment', (d) => balance > 0 && d < until);
    for (const e of paid as Extract<LoanEvent, { type: 'overpayment' }>[]) {
      const x = Math.min(gr(e.amount), balance);
      if (!x) continue;
      extra += x;
      balance -= x;
      if (!balance) break;
      if (e.effect === 'lower') plan();
      else if (terms.kind === 'equal') left = monthsFor(balance, monthly(), payment);
      else left = monthsFor(balance, 0, part);
    }

    rows.push({
      n,
      date,
      rate,
      payment: zl(principal + interest),
      interest: zl(interest),
      principal: zl(principal),
      overpayment: zl(extra),
      balance: zl(balance),
    });
  }
  return rows;
}

export interface Totals {
  interest: number;
  overpayments: number;
  count: number;
  end: string | null;
}

export function totals(rows: Installment[]): Totals {
  return {
    interest: zl(rows.reduce((s, r) => s + gr(r.interest), 0)),
    overpayments: zl(rows.reduce((s, r) => s + gr(r.overpayment), 0)),
    count: rows.length,
    end: rows.at(-1)?.date ?? null,
  };
}

export interface LoanStatus {
  balance: number;
  paidCount: number;
  leftCount: number;
  paidPrincipal: number;
  paidInterest: number;
  paidOverpayments: number;
  interestLeft: number;
  /** The latest installment due by `today`, or the first one when none is due yet. */
  current: Installment | null;
  next: Installment | null;
  last: Installment | null;
}

/** Where the loan stands on `today`. */
export function status(terms: LoanTerms, rows: Installment[], today: string): LoanStatus {
  const done = rows.filter((r) => r.date <= today);
  const sum = (list: Installment[], f: (r: Installment) => number) =>
    zl(list.reduce((s, r) => s + gr(f(r)), 0));
  return {
    balance: done.at(-1)?.balance ?? terms.amount,
    paidCount: done.length,
    leftCount: rows.length - done.length,
    paidPrincipal: sum(done, (r) => r.principal + r.overpayment),
    paidInterest: sum(done, (r) => r.interest),
    paidOverpayments: sum(done, (r) => r.overpayment),
    interestLeft: sum(rows.slice(done.length), (r) => r.interest),
    current: done.at(-1) ?? rows[0] ?? null,
    next: rows[done.length] ?? null,
    last: rows.at(-1) ?? null,
  };
}

export interface Simulation {
  amount: number;
  monthly: boolean;
  effect: OverpaymentEffect;
  /** First overpayment: after the last installment before this day. */
  from: string;
}

export interface SimulationResult {
  before: Totals & { payment: number | null };
  after: Totals & { payment: number | null };
  savedInterest: number;
  fewerMonths: number;
}

/** What an overpayment would change. Saves nothing. */
export function simulate(terms: LoanTerms, events: LoanEvent[], s: Simulation): SimulationResult {
  const base = schedule(terms, events);
  const dates = s.monthly ? base.filter((r) => r.date >= s.from).map((r) => r.date) : [s.from];
  const extra: LoanEvent[] = dates.map((date) => ({
    type: 'overpayment',
    date,
    amount: s.amount,
    effect: s.effect,
  }));
  const after = schedule(terms, [...events, ...extra]);
  const nextPayment = (rows: Installment[]) => rows.find((r) => r.date > s.from)?.payment ?? null;
  const a = totals(base);
  const b = totals(after);
  return {
    before: { ...a, payment: nextPayment(base) },
    after: { ...b, payment: nextPayment(after) },
    savedInterest: zl(gr(a.interest) - gr(b.interest)),
    fewerMonths: a.count - b.count,
  };
}
