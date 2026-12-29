import { type IconName, plain } from '../../ui';
import { tr } from '../../core/i18n';
import type { Jar } from '../savings/model';

export interface EnvelopeView {
  id: number;
  name: string;
  /** Its place on the list of eight colours. */
  color: number;
  icon: IconName;
  /** What is left at the end of a month stays in it. */
  keep: boolean;
  /** The person it is for; null for the whole home. */
  userId: number | null;
  person: string | null;
  categories: { id: number; name: string }[];
  /** The amount of the month with money moved in it, and the one set for it. */
  amount: number;
  base: number;
  /** Left from the month before. */
  carried: number;
  spent: number;
  left: number;
  over: boolean;
  count: number;
  /** Average spending of at most three months; null without them. */
  usual: number | null;
}

export type JarView = Jar;

export interface PaymentView {
  id: string;
  billId: number | null;
  loanId: number | null;
  name: string;
  date: string;
  amount: number;
  usual: number | null;
  estimated: boolean;
  paid: boolean;
  varies: boolean;
  /** How much less than usual it cost; below zero: more. */
  saved: number | null;
}

export interface FixedView {
  name: string;
  amount: number;
  estimated: boolean;
  due: { amount: number; count: number; estimated: boolean };
  /** Spending of this kind that belongs to no payment. */
  other: { amount: number; count: number };
  items: PaymentView[];
}

/** The amount comes only from spending of the month: no payment is confirmed yet. Told by count, as a refund may bring the amount to zero. */
export const fromSpendingOnly = (f: FixedView) => !f.items.length && f.other.count > 0;

/** From `envelopes?month=2026-12`. */
export interface MonthView {
  month: string;
  from: string;
  to: string;
  started: boolean;
  /** Amounts were set for this very month; else they come from an earlier one. */
  set: boolean;
  canChange: boolean;
  /** Null for a child, who sees only what is theirs. */
  money: {
    income: number;
    usualIncome: boolean;
    passed: number;
    spent: number;
    balance: number;
    pool: number;
  } | null;
  envelopes: EnvelopeView[];
  totals: {
    amount: number;
    spent: number;
    left: number;
    over: number;
    perDay: number | null;
    daysLeft: number;
  };
  fixed: FixedView | null;
  jars: JarView[];
  unassigned: { amount: number; count: number };
  /** What each other person hid from the member this month, also at zero. */
  personal: { userId: number; name: string; amount: number }[];
  noRate: number;
  duplicates: number;
}

/** From `envelopes/start`: ready envelopes for a home without any. */
export interface Starting {
  known: boolean;
  items: {
    key: string;
    name: string;
    color: number;
    icon: IconName;
    usual: number;
    amount: number;
    joins: string[];
    examples: string[];
  }[];
}

/** One end of a move of money: an envelope, a jar, or neither, which is the money to distribute. */
export interface Side {
  envelope?: number;
  jar?: number;
}
export interface Place {
  key: string;
  side: Side;
  name: string;
  /** What it has to give. */
  has: number;
  /** What it is short of. */
  missing: number;
  color: string;
  icon: IconName;
}

export const POOL = 'pool';
export const envelopeKey = (id: number) => `envelope-${id}`;
export const jarKey = (id: number) => `jar-${id}`;

/** Everything money can move between in a month. */
export function places(m: MonthView): Place[] {
  const pool = m.money?.pool ?? 0;
  return [
    {
      key: POOL,
      side: {},
      name: tr('envelopes.toDistribute'),
      icon: 'budget' as const,
      has: Math.max(0, pool),
      missing: Math.max(0, -pool),
      color: 'var(--ok)',
    },
    ...m.envelopes.map((e) => ({
      key: envelopeKey(e.id),
      side: { envelope: e.id },
      name: e.name,
      icon: e.icon,
      has: Math.max(0, e.left),
      missing: Math.max(0, -e.left),
      color: `var(--env-${e.color})`,
    })),
    ...m.jars.map((j) => ({
      key: jarKey(j.id),
      side: { jar: j.id },
      name: j.name,
      icon: 'jar' as const,
      has: j.saved,
      missing: 0,
      color: 'var(--jar)',
    })),
  ];
}

/** What a move proposes: what the target is short of, else a round hundred, never more than there is. */
export const proposed = (from: Place, to: Place) => Math.min(from.has, to.missing || 100);

const grosze = (x: number | null) => Math.round((x ?? 0) * 100);

/** Money left to distribute while new amounts are being typed. */
export const poolAfter = (pool: number, before: number[], now: (number | null)[]) =>
  (grosze(pool) +
    before.reduce((s, x) => s + grosze(x), 0) -
    now.reduce<number>((s, x) => s + grosze(x), 0)) /
  100;

/** The usual spending up to full 10 zł, as the first amounts are. */
export const upToTen = (x: number) => Math.ceil(x / 10) * 10;

/** From `envelopes/kinds`: a kind of shop and where it goes. */
export interface ShopKind {
  kind: string;
  name: string;
  /** Words in the name of an envelope it probably belongs to. */
  words: string[];
  examples: string[];
  envelopeId: number | null;
  /** To the regular payments. */
  fixed: boolean;
  /** The name of that place; null when it goes nowhere. */
  place: string | null;
}

/** Kinds that fit the name of an envelope, told by its words: "Ubrania dzieci" is clothes and shops for children. */
export function proposedKinds(name: string, kinds: ShopKind[]): ShopKind[] {
  const words = plain(name).split(/[^a-z0-9]+/);
  return kinds.filter((k) => k.words.some((w) => words.includes(w)));
}
