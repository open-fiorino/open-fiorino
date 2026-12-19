export const GROUPS = ['fixed', 'daily', 'seasonal'] as const;
export type Group = (typeof GROUPS)[number];

const cents = (x: number) => Math.round(x * 100);
const zl = (c: number) => c / 100;
const PLN = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});

/** `2026-12` -> `2026-11`. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  const next = addMonths(month, 1);
  const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 0));
  return { from: `${month}-01`, to: last.toISOString().slice(0, 10) };
}

export interface EnvelopeInput {
  id: number;
  plan: number;
  spent: number;
}

export interface EnvelopeState extends EnvelopeInput {
  left: number;
  over: boolean;
}

export interface MonthSummary {
  plan: number;
  spent: number;
  left: number;
  unassigned: number;
  /** Purchases other people hid from the member, outside every envelope. */
  personal: number;
  expenses: number;
  over: number;
}

/** Left per envelope and the month's totals; `unassigned` is spending outside every envelope, `personal` hidden from the member. */
export function summarize(
  envelopes: EnvelopeInput[],
  unassigned: number,
  personal = 0,
): { envelopes: EnvelopeState[]; totals: MonthSummary } {
  const states = envelopes.map((e) => {
    const left = zl(cents(e.plan) - cents(e.spent));
    return { ...e, left, over: left < 0 };
  });
  const plan = states.reduce((s, e) => s + cents(e.plan), 0);
  const spent = states.reduce((s, e) => s + cents(e.spent), 0);
  return {
    envelopes: states,
    totals: {
      plan: zl(plan),
      spent: zl(spent),
      left: zl(plan - spent),
      unassigned: zl(cents(unassigned)),
      personal: zl(cents(personal)),
      expenses: zl(spent + cents(unassigned) + cents(personal)),
      over: states.filter((e) => e.over).length,
    },
  };
}

/**
 * Plan moved from one envelope to another. The source can give only what it still has left,
 * so the total plan stays the same and no envelope goes below zero.
 */
export function movePlan(
  from: EnvelopeInput,
  to: EnvelopeInput,
  amount: number,
): { from: number; to: number } | { error: string } {
  if (from.id === to.id) return { error: 'Wybierz inną kopertę.' };
  const a = cents(amount);
  if (a <= 0) return { error: 'Podaj kwotę większą od zera.' };
  const free = cents(from.plan) - cents(from.spent);
  if (a > free) {
    return free > 0
      ? { error: `W tej kopercie zostało tylko ${PLN.format(free / 100)} zł.` }
      : { error: 'W tej kopercie nic nie zostało.' };
  }
  return { from: zl(cents(from.plan) - a), to: zl(cents(to.plan) + a) };
}

const FIXED = ['mieszkanie', 'rachunki', 'subskrypcje', 'czynsz', 'kredyt', 'ubezpieczenie', 'media'];
const SEASONAL = ['prezenty', 'ubrania', 'wakacje', 'ferie', 'urlop', 'święta'];

/** A first guess of the group from a category name. */
export function guessGroup(name: string): Group {
  const n = name.toLowerCase();
  if (FIXED.some((w) => n.includes(w))) return 'fixed';
  if (SEASONAL.some((w) => n.includes(w))) return 'seasonal';
  return 'daily';
}

export interface Proposal {
  categoryId: number;
  name: string;
  group: Group;
  average: number;
  plan: number;
}

/**
 * Starting envelopes: one per category with spending in the given months,
 * planned at the monthly average rounded up to 10 zł. Biggest first.
 */
export function propose(
  spending: { categoryId: number; name: string; spent: number }[],
  months: number,
): Proposal[] {
  return spending
    .filter((s) => s.spent > 0)
    .map((s) => {
      const average = Math.round(cents(s.spent) / months) / 100;
      return {
        categoryId: s.categoryId,
        name: s.name,
        group: guessGroup(s.name),
        average,
        plan: Math.ceil(average / 10) * 10,
      };
    })
    .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
}
