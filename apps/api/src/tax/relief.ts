import { daysBetween, monthEnd } from '../common/dates.js';
import { grosze, round2 } from '../common/money.js';
import { tr } from '../i18n/texts.js';

/** Accounts with a tax relief: what was paid in a year against the limit, the IKZE deduction, PPK payers. */

export type Payer = 'self' | 'employer' | 'state';
export const PAYERS: readonly Payer[] = ['self', 'employer', 'state'];
/**
 * Rates of the income tax by its form. IKZE lowers the income on the scale and at the linear rate, and the
 * revenue on the lump sum (art. 11 of its act; 12.5% is rent above 100 000 zł); a tax card has no deduction.
 */
export const TAX_RATES = {
  scale: [12, 32],
  linear: [19],
  lump: [17, 15, 14, 12.5, 12, 10, 8.5, 5.5, 3, 2],
  card: [0],
} as const satisfies Record<string, readonly number[]>;
export type TaxForm = keyof typeof TAX_RATES;
export const TAX_FORMS = Object.keys(TAX_RATES) as [TaxForm, ...TaxForm[]];

/** The form and rate to count with: a rate the form does not have gives way to its first one. */
export function taxOf(form: TaxForm, rate: number | null): { form: TaxForm; rate: number } {
  const rates: readonly number[] = TAX_RATES[form];
  return { form, rate: rate !== null && rates.includes(rate) ? rate : rates[0] };
}

/** Only a business may choose these forms. */
export const businessOnly = (form: TaxForm) => form === 'linear' || form === 'card';

export interface LimitState {
  limit: number;
  paid: number;
  /** What may still be paid in, never below zero. */
  left: number;
  /** Paid above the limit; zero when within it. */
  over: number;
  /** Paid as a share of the limit, not capped. */
  share: number;
}

export function limitState(paid: number, limit: number): LimitState {
  const p = grosze(paid);
  const l = grosze(limit);
  return {
    limit: round2(limit),
    paid: p / 100,
    left: Math.max(l - p, 0) / 100,
    over: Math.max(p - l, 0) / 100,
    share: l > 0 ? p / l : 0,
  };
}

/** The deposits of an account in a year: typed in by the person when given, otherwise counted from operations. */
export const paidOf = (counted: number, stated: number | null) => (stated === null ? counted : stated);

/** IKZE lowers the income by the deposits (up to the limit), so the tax drops by them times the rate. */
export const ikzeBenefit = (paid: number, limit: number, rate: number) =>
  round2((Math.min(Math.max(paid, 0), limit) * rate) / 100);

/** Who paid a PPK deposit: as recorded, or guessed from the words of its description. */
export function payerOf(payer: Payer | null, comment: string): Payer {
  if (payer) return payer;
  const text = comment.toLowerCase();
  if (/pracodaw|employer/.test(text)) return 'employer';
  if (/dopłat|doplat|powitaln|roczn|państw|panstw|skarb|fundusz pracy/.test(text)) return 'state';
  return 'self';
}

export interface PpkDeposit {
  date: string;
  amount: number;
  payer: Payer | null;
  comment: string;
}

export type Split = Record<Payer, number>;

/** Deposits split by who paid them, in the year and since the account started. */
export function ppkSplit(deposits: PpkDeposit[], year: number): { year: Split; total: Split } {
  const y = { self: 0, employer: 0, state: 0 };
  const t = { self: 0, employer: 0, state: 0 };
  for (const d of deposits) {
    if (d.amount <= 0) continue;
    const who = payerOf(d.payer, d.comment);
    t[who] += grosze(d.amount);
    if (Number(d.date.slice(0, 4)) === year) y[who] += grosze(d.amount);
  }
  const back = (s: Split): Split => ({
    self: s.self / 100,
    employer: s.employer / 100,
    state: s.state / 100,
  });
  return { year: back(y), total: back(t) };
}

export interface Term {
  /** Shown with the deposit limits or with the taxes. */
  about: 'limits' | 'taxes';
  date: string;
  text: string;
  /** Days from `today`; negative once it has passed. */
  days: number;
}

/** Tax dates of a year in order, counted from `today`. `oki`: the day OKI starts, when the act is in force. */
export function terms(year: number, today: string, pitDeadline: string, oki: string | null = null): Term[] {
  const list: Omit<Term, 'days'>[] = [
    { about: 'limits', date: `${year}-12-31`, text: tr('tax.termDeposits', { year }) },
    { about: 'taxes', date: monthEnd(year + 1, 2), text: tr('tax.termPit8c', { year }) },
    { about: 'taxes', date: pitDeadline, text: tr('tax.termReturn', { year }) },
  ];
  if (oki && oki.startsWith(String(year + 1)))
    list.push({ about: 'limits', date: oki, text: tr('tax.termOki') });
  return list
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({ ...t, days: daysBetween(today, t.date) }));
}
