export type Group = 'fixed' | 'daily' | 'seasonal';

export const GROUPS: { value: Group; label: string }[] = [
  { value: 'fixed', label: 'Stałe' },
  { value: 'daily', label: 'Codzienne' },
  { value: 'seasonal', label: 'Sezonowe' },
];

export interface EnvelopeView {
  id: number;
  name: string;
  group: Group;
  categories: { id: number; name: string }[];
  plan: number;
  spent: number;
  left: number;
  over: boolean;
  count: number;
  /** The person the envelope is for; null for the whole household. */
  userId: number | null;
  person: string | null;
}

export interface MonthView {
  month: string;
  from: string;
  to: string;
  hasPlan: boolean;
  previousHasPlan: boolean;
  envelopes: EnvelopeView[];
  unassigned: { amount: number; count: number };
  /** What each other person hid from the member this month, also at zero; it belongs to no envelope. */
  personal: { userId: number; name: string; amount: number }[];
  totals: {
    plan: number;
    spent: number;
    left: number;
    unassigned: number;
    personal: number;
    expenses: number;
    over: number;
  };
  /** Spending without a known NBP rate, left out of the sums. */
  noRate: number;
  /** Possible duplicates not decided yet, left out of the spending. */
  duplicates: number;
}

export interface Proposal {
  from: string;
  to: string;
  items: { categoryId: number; name: string; group: Group; average: number; plan: number }[];
}

export const thisMonth = () => new Date().toLocaleDateString('sv-SE').slice(0, 7);

/** Envelopes by group, in the order of `GROUPS`; empty groups left out. */
export function byGroup(envelopes: EnvelopeView[]) {
  return GROUPS.map((g) => {
    const items = envelopes.filter((e) => e.group === g.value);
    const cents = (f: (e: EnvelopeView) => number) => items.reduce((s, e) => s + Math.round(f(e) * 100), 0);
    return { ...g, items, plan: cents((e) => e.plan) / 100, spent: cents((e) => e.spent) / 100 };
  }).filter((g) => g.items.length);
}

/** Share of the plan still left, for the envelope picture. */
export const level = (e: Pick<EnvelopeView, 'plan' | 'left'>) => (e.plan > 0 ? e.left / e.plan : 0);

/** What "Dołóż z …" suggests: the overspend, but no more than the source has left. */
export function suggestedMove(target: EnvelopeView, source: EnvelopeView | undefined): number | null {
  if (!source || source.left <= 0) return null;
  if (!target.over) return null;
  return Math.min(-target.left, source.left);
}
