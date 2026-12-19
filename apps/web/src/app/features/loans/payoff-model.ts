import { longMonth, plural } from '../../ui';

export interface Plan {
  end: string | null;
  months: number;
  interest: number;
  fees: number;
  balance: { month: string; total: number }[];
  loans: { id: number; end: string }[];
}
export type Order = 'avalanche' | 'snowball';

/** From `loans/payoff?extra=500`. */
export interface Payoff {
  loans: { id: number; name: string; balance: number; rate: number; payment: number }[];
  now: Plan;
  avalanche: Plan;
  snowball: Plan;
}

export const ORDERS: { value: Order; label: string; text: string }[] = [
  {
    value: 'avalanche',
    label: 'Najdroższy najpierw',
    text: 'Nadpłata idzie w najwyższe oprocentowanie. Najmniej odsetek.',
  },
  {
    value: 'snowball',
    label: 'Najmniejszy najpierw',
    text: 'Nadpłata idzie w najmniejsze saldo. Najszybciej znika pierwszy kredyt.',
  },
];

/** What a plan changes against the installments alone. */
export function gain(now: Plan, plan: Plan) {
  const saved = Math.round((now.interest - plan.interest - plan.fees) * 100) / 100;
  return { months: now.months - plan.months, saved };
}

/** `2 lata i 3 miesiące` */
export function span(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [
    y ? plural(y, 'rok', 'lata', 'lat') : '',
    m || !y ? plural(m, 'miesiąc', 'miesiące', 'miesięcy') : '',
  ];
  return parts.filter(Boolean).join(' i ');
}

/** Both lines on the months of the longer one; a repaid plan stays at zero. */
export function lines(now: Plan, plan: Plan) {
  const longer = now.balance.length >= plan.balance.length ? now : plan;
  const at = (p: Plan) => longer.balance.map((_, i) => p.balance[i]?.total ?? 0);
  return { dates: longer.balance.map((b) => `${b.month}-01`), plan: at(plan), now: at(now) };
}

export const ending = (p: Plan) => (p.end ? longMonth(p.end) : '');
