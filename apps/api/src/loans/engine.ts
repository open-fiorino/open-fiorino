/** Loan schedule month by month. Money in and out in zloty; inside everything is whole grosze. */
import { addDays, addMonths } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { type DayCount, workingDay, yearPart } from './calendar.js';

export type LoanKind = 'equal' | 'decreasing';
export type OverpaymentEffect = 'shorter' | 'lower';

/** Money the bank gave out, or a fee it added to the principal, on a day. */
export interface Payout {
  date: string;
  amount: number;
}

export interface LoanTerms {
  /** Granted by the contract, with costs added to the principal; `payouts` may add up to less. */
  amount: number;
  /** Day of the first installment; the next ones fall on the same day of later months. */
  firstDue: string;
  months: number;
  /** Yearly interest in percent. */
  rate: number;
  kind: LoanKind;
  /** Interest-only installments at the start; they count in `months`. */
  grace?: number;
  /** Tranches in the order of days; empty: the whole amount a month before the first installment. */
  payouts?: Payout[];
  dayCount?: DayCount;
  /** An installment on a weekend or a holiday waits for the next working day. */
  workingDays?: boolean;
  /** The equal installment written in the contract; holds until something changes it. */
  payment?: number | null;
}

export type LoanEvent =
  | { type: 'rate'; date: string; rate: number }
  | { type: 'overpayment'; date: string; amount: number; effect: OverpaymentEffect }
  /** The balance the bank shows after the last installment before this day. */
  | { type: 'balance'; date: string; amount: number };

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

/** Day of installment `n`, counted from 1. */
export function dueOn(terms: Pick<LoanTerms, 'firstDue' | 'workingDays'>, n: number): string {
  const day = addMonths(terms.firstDue, n - 1);
  return terms.workingDays ? workingDay(day) : day;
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
 *
 * With tranches or a day count the interest of an installment covers the days since the one before it, each
 * tranche from its own day. Banks count the equal installment from the whole amount granted, also while a part of
 * it still waits to be paid out, and from what is left when something changes later.
 */
export function schedule(terms: LoanTerms, events: LoanEvent[] = []): Installment[] {
  const pending = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const rows: Installment[] = [];
  const grace = Math.min(terms.grace ?? 0, terms.months - 1);
  const payouts = [...(terms.payouts ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const dayCount = terms.dayCount ?? 'months';
  const byDays = dayCount !== 'months' || payouts.length > 0;
  let fromContract = terms.payment ? grosze(terms.payment) : 0;
  let balance = payouts.length ? 0 : grosze(terms.amount);
  let since = payouts[0]?.date ?? dueOn(terms, 0);
  let rate = terms.rate;
  let left = terms.months - grace;
  let payment = 0;
  let part = 0;
  /** Nothing repaid early yet, so the first full installment still comes from the amount granted. */
  let whole = true;
  const monthly = () => rate / 100 / 12;
  /** From the whole amount granted at first, later from what is owed with the tranches still to come. */
  const plan = (first = false) => {
    const owed = first ? grosze(terms.amount) : balance + payouts.reduce((s, p) => s + grosze(p.amount), 0);
    if (terms.kind === 'equal') payment = fromContract || Math.round(annuity(owed, monthly(), left));
    else part = Math.max(1, Math.round(owed / left));
  };
  const take = (types: LoanEvent['type'][], when: (date: string) => boolean) => {
    const out: LoanEvent[] = [];
    for (let i = 0; i < pending.length; i++) {
      if (types.includes(pending[i].type) && when(pending[i].date)) out.push(...pending.splice(i--, 1));
    }
    return out;
  };
  /** Interest up to `to`, taking in the tranches paid out on the way. */
  const accrue = (to: string): number => {
    const perYear = (from: string, day: string) =>
      (balance * rate * yearPart(from, day, dayCount === 'months' ? '30/360' : dayCount)) / 100;
    let interest = 0;
    while (payouts.length && payouts[0]!.date <= to) {
      const next = payouts.shift()!;
      interest += perYear(since, next.date);
      since = next.date;
      balance += grosze(next.amount);
    }
    interest += perYear(since, to);
    since = to;
    return Math.round(interest);
  };
  plan(true);

  for (let n = 1; (balance > 0 || payouts.length) && n <= MAX_MONTHS; n++) {
    const date = dueOn(terms, n);
    const changes = take(['rate'], (d) => d <= date);
    if (changes.length) {
      rate = (changes[changes.length - 1] as { rate: number }).rate;
      fromContract = 0;
      plan(whole && n <= grace + 1);
    }
    const interest = byDays ? accrue(date) : Math.round(balance * monthly());
    let principal = 0;
    if (n > grace) {
      principal = terms.kind === 'equal' ? Math.max(0, payment - interest) : part;
      if ((left <= 1 && !payouts.length) || principal > balance) principal = balance;
      left = Math.max(1, left - 1);
    }
    balance -= principal;

    let extra = 0;
    const until = dueOn(terms, n + 1);
    const paid = take(['overpayment', 'balance'], (d) => balance > 0 && d < until);
    if (paid.length) whole = false;
    for (const e of paid as Exclude<LoanEvent, { type: 'rate' }>[]) {
      if (e.type === 'balance') {
        balance = grosze(e.amount);
        fromContract = 0;
        plan();
        if (!balance) break;
        continue;
      }
      const x = Math.min(grosze(e.amount), balance);
      if (!x) continue;
      extra += x;
      balance -= x;
      if (!balance) break;
      if (e.effect === 'lower') {
        fromContract = 0;
        plan();
      } else if (terms.kind === 'equal') left = monthsFor(balance, monthly(), payment);
      else left = monthsFor(balance, 0, part);
    }

    rows.push({
      n,
      date,
      rate,
      payment: fromGrosze(principal + interest),
      interest: fromGrosze(interest),
      principal: fromGrosze(principal),
      overpayment: fromGrosze(extra),
      balance: fromGrosze(balance),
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
    interest: fromGrosze(rows.reduce((s, r) => s + grosze(r.interest), 0)),
    overpayments: fromGrosze(rows.reduce((s, r) => s + grosze(r.overpayment), 0)),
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
    fromGrosze(list.reduce((s, r) => s + grosze(f(r)), 0));
  const last = done.at(-1);
  // Tranches since the last installment are owed already, those to come are not.
  const given = (terms.payouts ?? [])
    .filter((p) => p.date <= today && (!last || p.date > last.date))
    .reduce((s, p) => s + grosze(p.amount), 0);
  const before = last ? grosze(last.balance) : terms.payouts?.length ? 0 : grosze(terms.amount);
  return {
    balance: fromGrosze(before + given),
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

/**
 * What was owed at the end of any past day: nothing before the money was given out, and an overpayment only from its
 * own day, though the schedule puts it with the installment before it. `rows`: the schedule with all of them.
 */
export function owedOn(
  terms: LoanTerms & { signed?: string | null },
  rows: Installment[],
  overpaid: { date: string; amount: number }[],
  day: string,
): number {
  const given = (terms.payouts ?? []).filter((p) => p.date <= day);
  const sum = (list: { amount: number }[]) => list.reduce((s, x) => s + grosze(x.amount), 0);
  const at = rows.findLastIndex((r) => r.date <= day);
  const last = rows[at];
  if (!last) {
    if (terms.payouts?.length) return fromGrosze(sum(given));
    const start = terms.signed && terms.signed < terms.firstDue ? terms.signed : dueOn(terms, 0);
    return day < start ? 0 : terms.amount;
  }
  const next = dueOn(terms, last.n + 1);
  const later = sum(overpaid.filter((o) => o.date > day && o.date < next));
  return fromGrosze(
    grosze(last.balance) +
      Math.min(later, grosze(last.overpayment)) +
      sum(given.filter((p) => p.date > last.date)),
  );
}

export interface RatePlan {
  /** Last day of the fixed rate; null when the rate follows the index from the start. */
  fixedUntil: string | null;
  /** Index plus margin assumed for the future. */
  forecast: number;
}

/**
 * Rate changes a variable rate implies: index plus margin after the fixed period, and from tomorrow
 * on, whatever was recorded before. Put them before recorded changes so a change on the same day wins.
 */
export function plannedRates(plan: RatePlan | null, today: string): LoanEvent[] {
  if (!plan) return [];
  const out: LoanEvent[] = [];
  if (plan.fixedUntil) out.push({ type: 'rate', date: addDays(plan.fixedUntil, 1), rate: plan.forecast });
  if (!plan.fixedUntil || plan.fixedUntil < today) {
    out.push({ type: 'rate', date: addDays(today, 1), rate: plan.forecast });
  }
  return out;
}

export interface Fee {
  /** Percent of the overpaid amount. */
  percent: number;
  /** Last day the bank charges it; null when it always does. */
  until: string | null;
}

/** What the bank takes for overpaying `amount` on `date`. */
export function overpaymentFee(fee: Fee | null, date: string, amount: number): number {
  if (!fee || (fee.until && date > fee.until)) return 0;
  return fromGrosze(Math.round((grosze(amount) * fee.percent) / 100));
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
  /** What the bank charges for the overpayments. */
  fee: number;
  /** Interest saved minus the fee. */
  net: number;
}

/** What an overpayment would change. Saves nothing. */
export function simulate(
  terms: LoanTerms,
  events: LoanEvent[],
  s: Simulation,
  fee: Fee | null = null,
): SimulationResult {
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
  const taken = new Map<Installment | undefined, number>();
  const charged = dates.reduce((sum, d) => {
    const row = after.findLast((r) => r.date <= d) ?? after[0];
    const used = taken.get(row) ?? 0;
    const x = Math.min(grosze(s.amount), grosze(row?.overpayment ?? 0) - used);
    taken.set(row, used + x);
    return sum + grosze(overpaymentFee(fee, d, fromGrosze(x)));
  }, 0);
  const saved = grosze(a.interest) - grosze(b.interest);
  return {
    before: { ...a, payment: nextPayment(base) },
    after: { ...b, payment: nextPayment(after) },
    savedInterest: fromGrosze(saved),
    fewerMonths: a.count - b.count,
    fee: fromGrosze(charged),
    net: fromGrosze(saved - charged),
  };
}

export interface OverpaymentEffectResult {
  savedInterest: number;
  fewerMonths: number;
  /** First installment after the overpayment, without it minus with it. */
  lowerPayment: number;
}

/** What one recorded overpayment changed: the schedule with every event against the one without it. */
export function overpaymentEffect(
  terms: LoanTerms,
  events: LoanEvent[],
  overpayment: LoanEvent,
): OverpaymentEffectResult {
  const withIt = schedule(terms, events);
  const without = schedule(
    terms,
    events.filter((e) => e !== overpayment),
  );
  const next = (rows: Installment[]) => grosze(rows.find((r) => r.date > overpayment.date)?.payment ?? 0);
  return {
    savedInterest: fromGrosze(grosze(totals(without).interest) - grosze(totals(withIt).interest)),
    fewerMonths: without.length - withIt.length,
    lowerPayment: fromGrosze(next(without) - next(withIt)),
  };
}

export interface Annex {
  /** What signing costs. */
  cost: number;
  /** New yearly rate in percent. */
  rate: number;
  /** How many installments the new rate holds; then the rate goes back to what it would have been. */
  months: number;
  /** The new rate starts with the first installment after this day. */
  from: string;
}

export interface AnnexResult {
  payment: number;
  newPayment: number;
  /** Installment now minus installment with the annex. */
  monthly: number;
  /** After how many installments the lower ones cover the cost; null when they never do. */
  payback: number | null;
  /** Lower installments within the annex minus its cost. */
  periodGain: number;
  /** Interest saved on the whole loan minus the cost. */
  wholeGain: number;
  verdict: 'pays' | 'long' | 'no';
  end: string | null;
}

/** What an annex with a new rate for a while would change. Saves nothing. */
export function annex(terms: LoanTerms, events: LoanEvent[], a: Annex): AnnexResult | null {
  const base = schedule(terms, events);
  const first = base.findIndex((r) => r.date > a.from);
  if (first < 0) return null;
  const end = addMonths(base[first].date, a.months);
  const rateAt = (r: Installment) => (r.date >= base[first].date && r.date < end ? a.rate : r.rate);
  // The rate path of the schedule, changed within the annex, replaces every rate change.
  const rates: LoanEvent[] = [];
  base.forEach((r, i) => {
    if (rateAt(r) !== (i ? rateAt(base[i - 1]) : terms.rate)) {
      rates.push({ type: 'rate', date: r.date, rate: rateAt(r) });
    }
  });
  const after = schedule(terms, [...events.filter((e) => e.type !== 'rate'), ...rates]);
  const within = (rows: Installment[]) => rows.filter((r) => r.date >= base[first].date && r.date < end);
  const sum = (rows: Installment[]) => rows.reduce((s, r) => s + grosze(r.payment), 0);
  const monthly = grosze(base[first].payment) - grosze(after[first].payment);
  const cost = grosze(a.cost);
  const payback = monthly > 0 ? Math.max(1, Math.ceil(cost / monthly)) : null;
  const count = within(base).length;
  const wholeGain = grosze(totals(base).interest) - grosze(totals(after).interest) - cost;
  return {
    payment: base[first].payment,
    newPayment: after[first].payment,
    monthly: fromGrosze(monthly),
    payback,
    periodGain: fromGrosze(sum(within(base)) - sum(within(after)) - cost),
    wholeGain: fromGrosze(wholeGain),
    verdict: payback !== null && payback <= count ? 'pays' : wholeGain > 0 ? 'long' : 'no',
    end: after.at(-1)!.date,
  };
}
