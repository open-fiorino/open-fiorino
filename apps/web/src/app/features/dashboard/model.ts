import { day, longMonth, plural } from '../../ui';
import type { Budget, JarTotals, PayFirst, SplitTotals, Week52 } from '../savings/model';

export interface Dashboard {
  day: string;
  budget: {
    month: string;
    from: string;
    to: string;
    envelopes: number;
    hasPlan: boolean;
    plan: number;
    spent: number;
    over: number;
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
    bought: number;
    since: string;
    syncing: boolean;
    chart: { dates: string[]; values: number[] } | null;
  } | null;
  loans: {
    id: number;
    name: string;
    bank: string;
    amount: number;
    balance: number;
    payment: number;
    principal: number;
    interest: number;
    dueDate: string | null;
    leftCount: number;
    end: string | null;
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
    transfer: boolean;
  }[];
  todo: {
    uncategorized: number;
    noEnvelope: number;
    noPrices: string[];
    oldStatements: { id: number; name: string; lastDate: string; days: number }[];
  };
}

export interface Todo {
  text: string;
  action: string;
  link: string;
  query?: Record<string, string>;
}

const expenses = (n: number) => plural(n, 'wydatek', 'wydatki', 'wydatków');

/** Things worth doing, only from what the data shows. */
export function todos(d: Dashboard): Todo[] {
  const t = d.todo;
  const list: Todo[] = [];
  if (t.uncategorized) {
    list.push({
      text: `${expenses(t.uncategorized)} bez kategorii`,
      action: 'Przypisz',
      link: '/transakcje',
      query: { category: 'none', kind: 'expense' },
    });
  }
  if (t.noEnvelope && d.methods.budget === 'envelopes') {
    list.push({
      text: `${expenses(t.noEnvelope)} poza kopertami w tym miesiącu`,
      action: 'Zobacz',
      link: '/transakcje',
      query: { from: d.budget.from, to: d.budget.to, kind: 'expense', envelope: 'none' },
    });
  }
  if (t.noPrices.length) {
    list.push({
      text: `Bez aktualnych cen: ${t.noPrices.join(', ')}`,
      action: 'Popraw',
      link: '/inwestycje',
    });
  }
  for (const a of t.oldStatements) {
    list.push({
      text: `Wyciąg z konta ${a.name} kończy się ${day(a.lastDate)}`,
      action: 'Wgraj nowy',
      link: '/import',
    });
  }
  return list;
}

/** `wtorek, 22 grudnia` */
export const weekday = (iso: string) =>
  new Intl.DateTimeFormat('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

export const today = () => new Date().toLocaleDateString('sv-SE');
