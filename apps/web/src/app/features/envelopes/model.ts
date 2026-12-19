import { tr } from '../../core/i18n';

export type Group = 'fixed' | 'daily' | 'seasonal';

export const GROUPS: { value: Group; label: string }[] = [
  { value: 'fixed', label: tr('envelopes.fixed') },
  { value: 'daily', label: tr('envelopes.daily') },
  { value: 'seasonal', label: tr('envelopes.seasonal') },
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
  /** Set only on the Buffer, which the month lists apart. */
  buffer?: boolean;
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
  /** Only with a Buffer and the envelopes method. */
  buffer: BufferView | null;
  /** Income of the month and the part of it not in any envelope yet; only with a Buffer. */
  inflow: { income: number; free: number } | null;
}

export interface Proposal {
  from: string;
  to: string;
  items: { categoryId: number; name: string; group: Group; average: number; plan: number }[];
}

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

/** What "Top up from …" suggests: the overspend, but no more than the source has left. */
export function suggestedMove(target: EnvelopeView, source: EnvelopeView | undefined): number | null {
  if (!source || source.left <= 0) return null;
  if (!target.over) return null;
  return Math.min(-target.left, source.left);
}

/** The Buffer of a month, outside "Do wydania"; `deficit` is what all envelopes over plan miss together. */
export interface BufferView {
  id: number;
  name: string;
  plan: number;
  left: number;
  carried: number;
  deficit: number;
}

/** What "Top up from the Buffer" moved, to show and to undo. */
export interface Covered {
  moves: { id: number; amount: number }[];
  total: number;
  left: number;
}

/** What "Top up from the Buffer" gives: what is missing, but no more than the Buffer has. */
export const coverAmount = (left: number, need: number) => Math.max(0, Math.min(left, need));

/** Each envelope's share of the money without one, and what stays without an envelope. */
export function splitLeft(free: number, amounts: (number | null)[]): number {
  const given = amounts.reduce<number>((s, a) => s + Math.round(Number(a ?? 0) * 100), 0);
  return (Math.round(free * 100) - given) / 100;
}

/** Leftover of a month that can carry over: what is left in envelopes not over plan. */
export const leftover = (envelopes: Pick<EnvelopeView, 'left'>[]) =>
  envelopes.reduce((s, e) => s + Math.max(0, Math.round(e.left * 100)), 0) / 100;

/** The Buffer as an envelope, for its dialog and for "Top up from …". */
export const bufferEnvelope = (b: BufferView): EnvelopeView => ({
  id: b.id,
  name: b.name,
  group: 'daily',
  categories: [],
  plan: b.plan,
  spent: 0,
  left: b.left,
  over: false,
  count: 0,
  userId: null,
  person: null,
  buffer: true,
});
