import type { DashboardLayout, FeatureId } from '../../core/features';
import { type IconName, plural } from '../../ui';
import type { Budget, JarTotals, PayFirst, SplitTotals, Week52 } from '../savings/model';
import { tr } from '../../core/i18n';

export interface Dashboard {
  day: string;
  budget: {
    month: string;
    from: string;
    to: string;
    envelopes: number;
    /** The home uses envelopes. */
    started: boolean;
    /** Money to distribute; null for a child. */
    pool: number | null;
    amount: number;
    spent: number;
    /** Envelopes over their amount, the most first. */
    over: { id: number; name: string; color: number; icon: IconName; left: number }[];
    /** Spending of the month without a known NBP rate, left out of `spent`. */
    noRate: number;
    /** Possible duplicates of the month, left out of `spent`. */
    duplicates: number;
    left: number;
    daysLeft: number;
    perDay: number;
    spentShare: number | null;
    timeShare: number;
    state: 'ok' | 'fast' | 'over';
  };
  methods: {
    budget: Budget;
    ratio: { needs: number; wants: number };
    addOns: { jars: boolean; payFirst: boolean; week52: boolean };
    split: SplitTotals | null;
    jars: JarTotals | null;
    payFirst: (PayFirst & { percent: number; month: string }) | null;
    week52: Week52 | null;
  };
  investments: {
    value: number;
    total: number;
    /** The most own money in the portfolio at once and the result against it. */
    own: number;
    share: number | null;
    since: string;
    syncing: boolean;
    chart: { dates: string[]; values: number[] } | null;
  } | null;
  loans: {
    id: number;
    name: string;
    bank: string;
    balance: number;
    payment: number;
    dueDate: string | null;
    /** Null for a loan shared by its balance only. */
    terms: { principal: number; interest: number; leftCount: number; end: string | null } | null;
  }[];
  savings: { total: number; bank: number; investments: number; skipped: number };
  accounts: {
    kind: 'bank' | 'broker';
    id: number;
    name: string;
    currency: string;
    balance: number | null;
  }[];
  recent: {
    id: number;
    date: string;
    amount: number;
    description: string;
    counterparty: string;
    category: string | null;
    account: string;
    currency: string;
    pln: number | null;
    transfer: boolean;
  }[];
  todo: {
    uncategorized: number;
    noEnvelope: number;
    noPrices: string[];
  };
}

export interface Todo {
  text: string;
  action: string;
  link: string;
  query?: Record<string, string>;
  /** The action changes household data, so only owners and managers get the button. */
  write: boolean;
}

const expenses = (n: number) => plural(n, 'dashboard.spendingCount');

/** Things worth doing, only from what the data shows. */
export function todos(d: Dashboard): Todo[] {
  const t = d.todo;
  const list: Todo[] = [];
  // A shop in no envelope is assigned there once; without envelopes each purchase gets a category.
  const envelopes = d.methods.budget === 'envelopes' && d.budget.envelopes > 0;
  if (t.uncategorized && !envelopes) {
    list.push({
      text: tr('dashboard.uncategorized', { uncategorized: expenses(t.uncategorized) }),
      action: tr('dashboard.assign'),
      link: '/transactions',
      query: { category: 'none', kind: 'expense' },
      write: true,
    });
  }
  if (t.noEnvelope && envelopes) {
    list.push({
      text: tr('dashboard.outsideEnvelopes', { noEnvelope: expenses(t.noEnvelope) }),
      action: tr('dashboard.assign'),
      link: '/envelopes',
      query: { loose: '1' },
      write: true,
    });
  }
  if (t.noPrices.length) {
    list.push({
      text: tr('dashboard.noPrices', { noPrices: t.noPrices.join(', ') }),
      action: tr('dashboard.fix'),
      link: '/investments',
      write: true,
    });
  }
  return list;
}

/** A card of the dashboard: the pillar it belongs to and whether it shows before anyone arranges them. */
export interface CardDef {
  id: string;
  label: string;
  feature?: FeatureId;
  visible: boolean;
}

export const CARDS: CardDef[] = [
  { id: 'budget', label: tr('dashboard.toSpend'), feature: 'saving', visible: true },
  { id: 'investments', label: tr('common.investments'), feature: 'investing', visible: true },
  { id: 'loans', label: tr('common.loans'), feature: 'loans', visible: true },
  { id: 'savings', label: tr('dashboard.savingsAndInvestments'), visible: true },
  { id: 'recent', label: tr('dashboard.latestTransactions'), feature: 'saving', visible: true },
  { id: 'todo', label: tr('dashboard.toDo'), visible: true },
  { id: 'accounts', label: tr('common.accounts'), visible: true },
];

export interface Placed {
  card: CardDef;
  shown: boolean;
}

/** Cards in the saved order; a card the saved layout does not know yet goes last, as visible as by default. */
export function arrange(cards: CardDef[], saved: DashboardLayout | null): Placed[] {
  const order = saved?.order ?? [];
  const known = cards
    .filter((c) => order.includes(c.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const fresh = cards.filter((c) => !order.includes(c.id));
  return [...known, ...fresh].map((card) => ({
    card,
    shown: order.includes(card.id) ? !saved!.hidden.includes(card.id) : card.visible,
  }));
}

/**
 * Moves card `id` one place up (-1) or down (1) among the cards `available` now, leaving the cards of
 * switched off pillars where they were.
 */
export function move(placed: Placed[], id: string, by: -1 | 1, available: (c: CardDef) => boolean): Placed[] {
  const at = placed.findIndex((p) => p.card.id === id);
  let to = at + by;
  while (to >= 0 && to < placed.length && !available(placed[to]!.card)) to += by;
  if (at < 0 || to < 0 || to >= placed.length) return placed;
  const next = [...placed];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

export const toLayout = (placed: Placed[]): DashboardLayout => ({
  order: placed.map((p) => p.card.id),
  hidden: placed.filter((p) => !p.shown).map((p) => p.card.id),
});
