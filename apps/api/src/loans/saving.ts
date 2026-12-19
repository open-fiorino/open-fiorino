/** Overpaying a loan against putting the same money aside. Pure: no database, no clock. */
import { fromGrosze, grosze } from '../common/money.js';
import { type Installment, type LoanEvent, type LoanTerms, schedule, type Simulation } from './engine.js';

/** Tax on interest in Poland. */
export const TAX = 0.19;
/** Percent a year left after tax. */
export const afterTax = (rate: number) => Math.round(rate * (1 - TAX) * 1000) / 1000;
/** What a deposit has to pay before tax to give as much as an overpayment at the loan's rate. */
export const needed = (loanRate: number) => Math.round((loanRate / (1 - TAX)) * 1000) / 1000;

export interface Lines {
  dates: string[];
  /** Left to repay after each installment, without and with the overpayments. */
  before: number[];
  after: number[];
  /** What each way earned so far: less interest and what freed money earned, or interest on savings after tax. */
  overpay: number[];
  save: number[];
}

/**
 * Both ways spend the same every month: the installment as it goes now and the extra money. Overpaying, whatever
 * is left once installments fall or end is put aside at the same rate, so the ways can be compared at any time.
 * `savingRate` is a percent a year before tax; the bank's fees for overpaying are taken off.
 */
export function lines(
  terms: LoanTerms,
  events: LoanEvent[],
  s: Simulation,
  savingRate: number,
  fee: (date: string, amount: number) => number = () => 0,
): Lines {
  const base = schedule(terms, events);
  const once = Math.max(
    0,
    base.findLastIndex((r) => r.date <= s.from),
  );
  const extraAt = (r: Installment, i: number) =>
    s.monthly ? (r.date >= s.from ? s.amount : 0) : i === once ? s.amount : 0;
  const added: LoanEvent[] = base.flatMap((r, i) =>
    extraAt(r, i)
      ? [{ type: 'overpayment', date: s.monthly ? r.date : s.from, amount: s.amount, effect: s.effect }]
      : [],
  );
  const after = schedule(terms, [...events, ...added]);
  const monthly = afterTax(savingRate) / 1200;
  const out: Lines = { dates: [], before: [], after: [], overpay: [], save: [] };
  // In grosze, not rounded on the way, so small sums earn too.
  let [potA, potB, put] = [0, 0, 0];
  const total = (r?: Installment) => (r ? grosze(r.payment) + grosze(r.overpayment) : 0);
  base.forEach((r, i) => {
    const x = after[i];
    const extra = grosze(extraAt(r, i));
    const early = x ? Math.max(0, grosze(x.overpayment) - grosze(r.overpayment)) : 0;
    const charged = early ? grosze(fee(s.monthly ? r.date : s.from, fromGrosze(early))) : 0;
    potA = potA * (1 + monthly) + total(r) + extra - total(x) - charged;
    potB = potB * (1 + monthly) + extra;
    put += extra;
    if (!put && !extra) return;
    out.dates.push(r.date);
    out.before.push(r.balance);
    out.after.push(x?.balance ?? 0);
    out.overpay.push(fromGrosze(Math.round(potA + grosze(r.balance) - grosze(x?.balance ?? 0) - put)));
    out.save.push(fromGrosze(Math.round(potB - put)));
  });
  return out;
}
