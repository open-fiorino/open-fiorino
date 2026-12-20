import { LIMITS } from './catalogue.js';
import { type Earned, levels, once } from './engine.js';

/** Loans of the home. Pure: no database, no clock. */

export interface LoanFacts {
  amount: number;
  /** The day it was taken. */
  from: string;
  /** Installments up to the end, as they are with what was overpaid, and as they would be without it. */
  rows: { date: string; payment: number; principal: number; interest: number; balance: number }[];
  plain: { date: string; interest: number }[];
  overpaid: { date: string; amount: number }[];
  /** Rates typed in with their days, oldest first, after the first one; only of a loan with a fixed rate. */
  rates: { date: string; rate: number }[];
  rate: number;
}

const sum = (xs: { interest: number }[]) => xs.reduce((s, x) => s + x.interest, 0);
const firstOf = (days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] ?? null;

/** Left to repay after everything paid up to `day`. */
export function owed(loan: LoanFacts, day: string): number {
  if (loan.rows[0] === undefined) return 0;
  return loan.rows.findLast((r) => r.date <= day)?.balance ?? loan.amount;
}
const rateOn = (l: LoanFacts, day: string) => l.rates.findLast((r) => r.date <= day)?.rate ?? l.rate;

export function debtBadges(loans: LoanFacts[], today: string): Earned[] {
  const past = loans.map((l) => ({ ...l, done: l.rows.filter((r) => r.date <= today) }));
  const paid = LIMITS.loanPaid.map((share) =>
    firstOf(past.map((l) => l.done.find((r) => r.balance <= l.amount * (1 - share) + 0.005)?.date)),
  );
  const gains = past.flatMap((l) => {
    const last = l.overpaid.findLast((o) => o.date <= today);
    if (!last || !l.rows.length || !l.plain.length) return [];
    const [now, before] = [l.rows.at(-1)!.date, l.plain.at(-1)!.date];
    return [
      {
        on: last.date,
        years: (Date.parse(before) - Date.parse(now)) / (365.25 * 86_400_000),
        interest: sum(l.plain) - sum(l.rows),
      },
    ];
  });
  const overpaid = past.flatMap((l) =>
    l.overpaid.filter((o) => o.date <= today).map((o) => ({ ...o, loan: l })),
  );
  const interest = gains.reduce((s, g) => s + g.interest, 0);
  const lastGain = gains
    .map((g) => g.on)
    .sort()
    .at(-1);

  return [
    ...levels('paidOffLoan', paid),
    ...levels(
      'shorterLoan',
      LIMITS.yearsShorter.map((n) => firstOf(gains.map((g) => (g.years >= n - 0.01 ? g.on : null)))),
    ),
    ...levels(
      'savedInterest',
      LIMITS.savedInterest.map((min) => (interest >= min ? lastGain : null)),
    ),
    ...once('firstOverpayment', firstOf(overpaid.map((o) => o.date))),
    ...once(
      'mostExpensiveFirst',
      firstOf(
        overpaid.map((o) => {
          const open = past.filter((l) => l.rows[0]! && l.rows[0].date <= o.date && owed(l, o.date) > 0);
          const others = open.filter((l) => l !== o.loan);
          const mine = rateOn(o.loan, o.date);
          return others.length && others.every((l) => rateOn(l, o.date) < mine) ? o.date : null;
        }),
      ),
    ),
    ...once(
      'betterTerms',
      firstOf(
        past.map((l) => {
          let before = l.rate;
          for (const r of l.rates) {
            if (r.date > today) break;
            if (r.rate < before) return r.date;
            before = r.rate;
          }
          return null;
        }),
      ),
    ),
    ...once(
      'bigOverpayment',
      firstOf(
        overpaid.map((o) => {
          const due = o.loan.rows.findLast((r) => r.date <= o.date) ?? o.loan.rows[0];
          return due && o.amount >= LIMITS.overpaidInstallments * due.payment ? o.date : null;
        }),
      ),
    ),
    ...once(
      'turningPoint',
      firstOf(
        past.map((l) => {
          const i = l.done.findIndex((r) => r.principal > r.interest);
          return i > 0 ? l.done[i]!.date : null;
        }),
      ),
    ),
    ...once(
      'debtFree',
      past.length && past.every((l) => l.done.length && l.done.at(-1)!.balance <= 0.005)
        ? past
            .map((l) => l.done.find((r) => r.balance <= 0.005)!.date)
            .sort()
            .at(-1)
        : null,
    ),
  ];
}
