/** Accounts with a tax relief: what was paid in a year against the limit, the IKZE deduction, PPK payers. */

export type Payer = 'self' | 'employer' | 'state';
export const PAYERS: readonly Payer[] = ['self', 'employer', 'state'];
export const IKZE_RATES = [12, 19, 32] as const;
export type IkzeRate = (typeof IKZE_RATES)[number];

const cents = (x: number) => Math.round(x * 100);
const round2 = (x: number) => cents(x) / 100;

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
  const p = cents(paid);
  const l = cents(limit);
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
    t[who] += cents(d.amount);
    if (Number(d.date.slice(0, 4)) === year) y[who] += cents(d.amount);
  }
  const back = (s: Split): Split => ({
    self: s.self / 100,
    employer: s.employer / 100,
    state: s.state / 100,
  });
  return { year: back(y), total: back(t) };
}

export interface Term {
  date: string;
  text: string;
  /** Days from `today`; negative once it has passed. */
  days: number;
}

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const lastOfFebruary = (year: number) => new Date(Date.UTC(year, 2, 0)).toISOString().slice(0, 10);

/** Tax dates of a year in order, counted from `today`. `oki`: the day OKI starts, when the act is in force. */
export function terms(year: number, today: string, pitDeadline: string, oki: string | null = null): Term[] {
  const list: Omit<Term, 'days'>[] = [
    { date: `${year}-12-31`, text: `Ostatni dzień wpłat na IKE i IKZE za ${year}` },
    { date: lastOfFebruary(year + 1), text: `Makler przysyła PIT-8C za ${year}` },
    { date: pitDeadline, text: `Zeznania roczne (PIT-36, PIT-37, PIT-38) i zapłata podatku za ${year}` },
  ];
  if (oki && oki.startsWith(String(year + 1)))
    list.push({ date: oki, text: 'Rusza Osobiste Konto Inwestycyjne' });
  return list
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({ ...t, days: daysBetween(today, t.date) }));
}
