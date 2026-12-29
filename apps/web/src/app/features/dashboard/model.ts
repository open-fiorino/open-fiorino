import type { DashboardLayout, FeatureId } from '../../core/features';
import type { DueReminder } from '../../core/reminders';
import {
  capital,
  day,
  dayMonth,
  dayOfMonth,
  type IconName,
  inMonthNamed,
  longMonth,
  money,
  monthsOf,
  percent,
  plural,
} from '../../ui';
import { type NewsRow, RULE_PLACES, RULES, type RuleState, stateText } from '../badges/model';
import type { Budget, JarTotals, PayFirst, SplitTotals, Week52 } from '../savings/model';
import type { CategoryLook } from '../transactions/look';
import { tr } from '../../core/i18n';
import { type Pillar, pillarOf } from '../../shell/nav';

/** The change of this month (null when it is not known) and amounts at the ends of twelve months. */
interface Trend {
  change: number | null;
  line: number[];
}

export interface AccountItem {
  id: number;
  name: string;
  currency: string;
  /** In the currency of the account; null when it is not known. */
  balance: number | null;
  /** The balance at today's rate. */
  pln: number | null;
}

export interface Tile {
  id: number;
  name: string;
  color: number;
  icon: IconName;
  /** All it had this month. */
  amount: number;
  left: number;
  over: boolean;
}

export interface Dashboard {
  day: string;
  budget: {
    month: string;
    /** The home uses envelopes. */
    started: boolean;
    /** Money to distribute; null for a child. */
    pool: number | null;
    envelopes: Tile[];
    amount: number;
    spent: number;
    /** Spending of the month without a known NBP rate, left out of `spent`. */
    noRate: number;
    /** Possible duplicates of the month, left out of `spent`. */
    duplicates: number;
    left: number;
    perDay: number;
    state: 'ok' | 'fast' | 'over';
    /** Everyday spending added up from the 1st to today. */
    days: number[];
    /** The whole month before, only without envelopes. */
    previous: number[] | null;
  };
  methods: {
    budget: Budget;
    ratio: { needs: number; wants: number };
    addOns: { jars: boolean; payFirst: boolean; week52: boolean; bills: boolean };
    split: SplitTotals | null;
    jars: JarTotals | null;
    payFirst: (PayFirst & { percent: number; month: string }) | null;
    week52: Week52 | null;
  };
  ahead: {
    next: {
      name: string;
      date: string;
      amount: number;
      estimated: boolean;
      billId: number | null;
      loanId: number | null;
    }[];
    /** The day of the next known income. */
    income: string | null;
    /** What leaves before it, or to the end of the month. */
    amount: number;
  };
  accounts: Trend & {
    count: number;
    known: number;
    /** Bank accounts of the home, as "Konta" lists them. */
    items: AccountItem[];
    balance: number;
    skipped: number;
  };
  investments:
    | (Trend & {
        value: number;
        syncing: boolean;
        /** The last session of all shares; null when it is not known. */
        session: { date: string; change: number; pct: number | null } | null;
        /** The whole result and its share of own money; null when it is not known. */
        result: { amount: number; share: number | null } | null;
      })
    | null;
  /** Term deposits at today's value; null without any this year. */
  deposits: (Trend & { value: number }) | null;
  loans: (Trend & { count: number; balance: number }) | null;
  recent: {
    id: number;
    date: string;
    amount: number;
    description: string;
    counterparty: string;
    category: string | null;
    look: CategoryLook | null;
    splits: { category: string }[];
    account: string;
    currency: string;
    pln: number | null;
    transfer: boolean;
    transferAccount: string | null;
  }[];
  todo: {
    uncategorized: number;
    noEnvelope: number;
    noPrices: string[];
  };
}

/** Whole zloty, the way the dashboard speaks: what is left is rounded down, the rest to the nearest. */
export const whole = (x: number) => money(Math.round(x), { digits: 0 });
export const wholeLeft = (x: number) => money(Math.floor(x), { digits: 0 });
/** The same amount without its minus: how much too much. */
const missing = (x: number) => whole(-Math.floor(x));

/** Envelopes in one card: all of them up to eight, else the seven closest to their end. */
export const TILES = 8;
export function tilesOf(all: Tile[]): { shown: Tile[]; more: number } {
  if (all.length <= TILES) return { shown: all, more: 0 };
  const share = (e: Tile) => (e.over ? e.left : e.amount > 0 ? e.left / e.amount : 1);
  const closest = [...all].sort((a, b) => Number(b.over) - Number(a.over) || share(a) - share(b));
  return { shown: closest.slice(0, TILES - 1), more: all.length - TILES + 1 };
}

const monthIndex = (d: string) => Number(d.slice(5, 7)) - 1;
export const daysOf = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** The main number of the month and one sentence about it. */
export function headline(d: Dashboard, canWrite: boolean) {
  const b = d.budget;
  const today = b.days.at(-1) ?? 0;
  if (!b.envelopes.length) {
    const before = b.previous?.[Math.min(b.days.length, b.previous.length) - 1];
    const difference = before === undefined ? 0 : Math.round(today) - Math.round(before);
    const last = inMonthNamed((monthIndex(b.month) + 11) % 12);
    return {
      heading: tr('dashboard.spentIn', { month: inMonthNamed(monthIndex(b.month)) }),
      amount: whole(today),
      bad: false,
      pill: null,
      say:
        before === undefined
          ? tr('dashboard.sinceFirst')
          : difference === 0
            ? tr('dashboard.sameAsBefore', { month: last })
            : tr(difference < 0 ? 'dashboard.lessThanBefore' : 'dashboard.moreThanBefore', {
                amount: whole(Math.abs(difference)),
                month: last,
              }),
    };
  }
  const perDay = wholeLeft(b.perDay);
  const pool = canWrite && b.pool !== null && b.pool >= 1;
  return {
    heading: tr(b.state === 'over' ? 'dashboard.over' : 'dashboard.toSpend'),
    amount: b.left < 0 ? missing(b.left) : wholeLeft(b.left),
    bad: b.state === 'over',
    pill:
      b.state === 'over'
        ? null
        : b.state === 'fast'
          ? { kind: 'warn' as const, label: tr('dashboard.tooFast') }
          : { kind: 'ok' as const, label: tr('dashboard.onPace') },
    say:
      b.state === 'over'
        ? pool
          ? tr('dashboard.poolCanHelp', { amount: wholeLeft(b.pool!) })
          : tr('dashboard.overSay')
        : b.left < 1
          ? tr('dashboard.planUsed')
          : b.state === 'fast'
            ? tr('dashboard.slowDown', { amount: perDay })
            : tr('dashboard.perDay', { amount: perDay, month: monthsOf()[monthIndex(b.month)]! }),
  };
}

/** What the chart says of one day. */
export function dayText(d: Dashboard, i: number): string {
  const b = d.budget;
  const date = dayOfMonth(`${b.month}-${String(i + 1).padStart(2, '0')}`);
  const spent = whole(b.days[i] ?? 0);
  if (b.envelopes.length)
    return tr('dashboard.dayPace', { date, spent, even: whole((b.amount * (i + 1)) / daysOf(b.month)) });
  const before = b.previous?.[i];
  return before === undefined
    ? tr('dashboard.daySpent', { date, spent })
    : tr('dashboard.dayBefore', {
        date,
        spent,
        month: inMonthNamed((monthIndex(b.month) + 11) % 12),
        before: whole(before),
      });
}

/** One row of things to do: a drawing, one or two lines and one button. */
export interface Todo {
  key: string;
  text: string;
  note?: string;
  /** The second line says something is wrong. */
  bad?: boolean;
  /** The icon of the screen it is about. */
  icon: IconName;
  /** The colour of the drawing, when the link does not give it; null is neutral. */
  pillar?: Pillar | null;
  action?: string;
  link?: string;
  query?: Record<string, string>;
  /** Ended here with a tick and undone with "Cofnij": a reminder, or a step of "Pay yourself first" or of the 52 weeks. */
  done?: 'reminder' | 'payFirst' | 'week52';
  /** Reminders behind the row. */
  reminders?: string[];
  /** Opening the link ends the reminders: they have no end of their own. */
  ends?: boolean;
  /** What a screen reader hears once it is ended. */
  said?: string;
}

/** The pillar whose colour the drawing of a row takes; empty for none. */
export const pillarOfTodo = (t: Todo): string =>
  (t.pillar !== undefined ? t.pillar : t.link ? pillarOf(t.link) : null) ?? '';

/** As many rows show before "Jeszcze n". */
export const SHOWN = 3;

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** `dziś`, `jutro`, `za 3 dni`: how long until `date`; null once it is past. */
export function daysLeft(date: string, today: string): string | null {
  const n = daysBetween(today, date);
  if (n < 0) return null;
  if (n === 0) return tr('dashboard.today');
  if (n === 1) return tr('dashboard.tomorrow');
  return tr('dashboard.inDays', { days: plural(n, 'common.dayCount') });
}

/** The second line of a reminder: its amount or else its day, the days left and its own words. */
const lineOf = (r: DueReminder, today: string) => {
  const parts = [
    r.amount !== null ? money(r.amount) : r.date !== null ? dayMonth(r.date) : null,
    r.date === null ? null : daysLeft(r.date, today),
    r.note,
  ].filter((p) => p !== null);
  return parts.length ? capital(parts.join(', ')) : undefined;
};

const PILLARS: Record<DueReminder['kind'], Pillar | null> = {
  own: null,
  ike: 'investing',
  pit: 'investing',
  price: 'investing',
  payment: 'saving',
  statement: 'saving',
  bank: 'saving',
  envelope: 'saving',
  deposit: 'saving',
  loan: 'debts',
  rate: 'debts',
};
const ICONS: Record<DueReminder['kind'], IconName> = {
  own: 'bell',
  ike: 'limits',
  pit: 'taxes',
  price: 'shares',
  payment: 'payments',
  statement: 'file',
  bank: 'bank',
  envelope: 'envelope',
  deposit: 'deposit',
  loan: 'loans',
  rate: 'loans',
};

/** A reminder as a row: ended here when it is paid or done, else it leads to its screen. */
export function reminderRow(r: DueReminder, today: string): Todo {
  const row: Todo = {
    key: r.key,
    text: r.title,
    note: lineOf(r, today),
    icon: ICONS[r.kind],
    pillar: PILLARS[r.kind],
    reminders: [r.key],
  };
  if (r.kind === 'payment' || r.kind === 'loan' || r.kind === 'own') {
    const paid = r.kind !== 'own';
    return {
      ...row,
      done: 'reminder',
      action: tr(paid ? 'dashboard.paid' : 'dashboard.done'),
      said: tr(paid ? 'dashboard.paidSaid' : 'dashboard.doneSaid', { text: r.title }),
    };
  }
  if (r.kind === 'statement') return { ...row, action: tr('dashboard.upload'), link: r.link ?? undefined };
  if (r.kind === 'bank') return { ...row, action: r.action ?? undefined, link: r.link ?? undefined };
  return { ...row, action: tr('dashboard.moreAction'), link: r.link ?? undefined, ends: r.kind === 'price' };
}

/** The last whole month clearly below the one before, from `GET dashboard/lower`. */
export interface Lower {
  month: string;
  before: string;
  spent: number;
  previous: number;
  less: number;
  /** Closed under this key, as a reminder is. */
  key: string;
}

/** One good thing at the bottom of things to do: a drawing, a short title, one line, and where a tap leads. */
export interface Good {
  kind: 'news' | 'spending' | 'rule';
  key: string;
  title: string;
  line: string;
  icon: IconName;
  /** The colour of the icon; null is neutral. */
  pillar: Pillar | null;
  link: string;
  query?: Record<string, string>;
}

/** Good things in their order: news of the crest, lower spending, then the closest rule never met. */
export function goodThings(
  news: NewsRow | null,
  lower: Lower | null,
  closest: { rule: RuleState; key: string } | null,
): Good[] {
  const all: Good[] = [];
  if (news)
    all.push({
      kind: 'news',
      key: 'badges',
      title: news.title,
      line: news.line,
      icon: 'badge',
      pillar: news.pillar,
      link: '/crest',
      query: news.open ? { open: news.open } : undefined,
    });
  if (lower) {
    all.push({
      kind: 'spending',
      key: lower.key,
      title: tr('dashboard.lessIn', {
        month: capital(inMonthNamed(monthIndex(lower.month))),
        amount: whole(lower.less),
      }),
      line: tr('dashboard.lessThan', { month: inMonthNamed(monthIndex(lower.before)) }),
      icon: 'chart',
      pillar: 'saving',
      link: '/transactions',
      query: { from: `${lower.month}-01`, to: `${lower.month}-${daysOf(lower.month)}`, kind: 'expense' },
    });
  }
  if (closest) {
    const { id } = closest.rule;
    const place = RULE_PLACES[id];
    all.push({
      kind: 'rule',
      key: closest.key,
      title: tr('badges.nearRule', { name: RULES[id].name }),
      line: stateText(closest.rule),
      icon: 'target',
      pillar: pillarOf(place.link),
      link: place.link,
      query: place.query,
    });
  }
  return all;
}

const expenses = (n: number) => plural(n, 'dashboard.spendingCount');

/** Everything to do in one list: envelopes over their amount, reminders by date, steps of saving, then the data. */
export function todos(d: Dashboard, due: DueReminder[], canWrite: boolean): Todo[] {
  const list: Todo[] = [];
  const b = d.budget;
  const envelopes = d.methods.budget === 'envelopes' && b.envelopes.length > 0;
  // Without any spending the first card asks for envelopes itself.
  if (canWrite && d.methods.budget === 'envelopes' && !b.envelopes.length && b.days.at(-1))
    list.push({
      key: 'start',
      text: tr('dashboard.setAmounts'),
      note: tr('dashboard.setAmountsText'),
      icon: 'envelope',
      action: tr('common.envelopes'),
      link: '/envelopes',
    });

  const over = due.filter((r) => r.kind === 'envelope');
  const tiles = b.envelopes.filter((e) => e.over).sort((x, y) => x.left - y.left);
  if (over.length && tiles.length) {
    const [one] = tiles;
    list.push({
      key: 'over',
      text: tiles.map((e) => e.name).join(', '),
      note: tr('dashboard.tooMuchBy', { amount: missing(tiles.reduce((s, e) => s + e.left, 0)) }),
      bad: true,
      icon: 'envelope',
      action: tr('dashboard.moreAction'),
      link: '/envelopes',
      query: tiles.length === 1 ? { envelope: String(one!.id) } : undefined,
      reminders: over.map((r) => r.key),
    });
  }
  for (const r of due.filter((x) => x.kind !== 'envelope').sort((x, y) => x.day.localeCompare(y.day)))
    list.push(reminderRow(r, d.day));

  const step = (key: 'payFirst' | 'week52', amount: number, note: string) => {
    const text = tr('dashboard.setAside', { amount: whole(amount) });
    list.push({
      key,
      text,
      note,
      icon: 'safe',
      pillar: 'saving',
      done: key,
      action: tr('common.saved'),
      said: tr('dashboard.savedSaid', { text }),
    });
  };
  if (d.methods.payFirst)
    step(
      'payFirst',
      d.methods.payFirst.amount,
      tr('dashboard.payFirstShare', {
        percent: d.methods.payFirst.percent,
        month: longMonth(d.methods.payFirst.month),
      }),
    );
  if (d.methods.week52)
    step('week52', d.methods.week52.amount ?? 0, tr('dashboard.week52', { week: d.methods.week52.week! }));
  if (!canWrite) return list;

  if (envelopes && b.pool !== null && Math.abs(b.pool) >= 1)
    list.push({
      key: 'pool',
      text: tr(b.pool > 0 ? 'dashboard.toDistribute' : 'dashboard.givenTooMuch', {
        amount: b.pool > 0 ? wholeLeft(b.pool) : missing(b.pool),
      }),
      icon: 'split',
      action: tr(b.pool > 0 ? 'dashboard.distribute' : 'dashboard.fix'),
      link: '/envelopes',
      query: { set: '1' },
    });
  const t = d.todo;
  // A shop in no envelope is assigned there once; without envelopes each purchase gets a category.
  if (t.uncategorized && !envelopes)
    list.push({
      key: 'uncategorized',
      text: tr('dashboard.uncategorized', { uncategorized: expenses(t.uncategorized) }),
      icon: 'receipt',
      action: tr('dashboard.assign'),
      link: '/transactions',
      query: { category: 'none', kind: 'expense' },
    });
  if (t.noEnvelope && envelopes)
    list.push({
      key: 'noEnvelope',
      text: tr('dashboard.outsideEnvelopes', { noEnvelope: expenses(t.noEnvelope) }),
      icon: 'shopping',
      action: tr('dashboard.assign'),
      link: '/envelopes',
      query: { loose: '1' },
    });
  if (d.accounts.skipped && !d.accounts.known)
    list.push({
      key: 'balance',
      text: tr('dashboard.setBalance'),
      note: tr('dashboard.setBalanceText'),
      icon: 'bank',
      action: tr('common.accounts'),
      link: '/accounts',
    });
  if (t.noPrices.length)
    list.push({
      key: 'noPrices',
      text: tr('dashboard.noPrices', { noPrices: t.noPrices.join(', ') }),
      icon: 'shares',
      action: tr('dashboard.fix'),
      link: '/investments',
    });
  return list;
}

/** Payments and installments come as reminders this many days ahead, as on the server. */
const PAYMENT_LEAD = 3;

/** With nothing to do: the next confirmed payment whose reminder is still to come; `off` are the kinds of reminders switched off. */
export function nextPayment(d: Dashboard, off: readonly string[]) {
  const next = d.ahead.next.find(
    (p) => daysBetween(d.day, p.date) > PAYMENT_LEAD && !off.includes(p.loanId === null ? 'payment' : 'loan'),
  );
  if (!next) return null;
  return { ...next, loan: next.loanId !== null };
}

export interface Change {
  id: 'accounts' | 'deposits' | 'loans';
  name: string;
  note: string;
  amount: number;
  change: number | null;
  /** Good news for the home: more money, less debt. */
  good: boolean;
  line: number[];
  link: string;
}

/** As many accounts show on their card before "Wszystkie". */
export const ACCOUNTS_SHOWN = 5;

/** The main card without a budget: the sum of the accounts, what this month changed, and the accounts themselves. */
export function accountsCard(d: Dashboard) {
  const a = d.accounts;
  const jars = d.methods.jars?.saved ?? 0;
  return {
    amount: whole(a.balance),
    pill:
      a.change === null
        ? null
        : {
            kind: Math.round(a.change) > 0 ? ('ok' as const) : ('neutral' as const),
            label: tr('dashboard.accountsChange', {
              amount: money(Math.round(a.change), { digits: 0, sign: true }),
              month: inMonthNamed(monthIndex(d.budget.month)),
            }),
          },
    note: jars
      ? tr('dashboard.inJars', { amount: whole(jars) })
      : a.skipped
        ? tr('dashboard.skipped', { count: a.skipped })
        : '',
    shown: a.items.slice(0, ACCOUNTS_SHOWN),
    more: a.items.length > ACCOUNTS_SHOWN,
  };
}

/**
 * What the home has on accounts and owes, each once, with the change of the month. Without a budget the main card
 * has the accounts already.
 */
export function changes(d: Dashboard, on: (f: FeatureId) => boolean): Change[] {
  const row = (x: Omit<Change, 'good' | 'change' | 'line'>, t: Trend, less = false): Change => ({
    ...x,
    change: t.change,
    good: less ? (t.change ?? 0) <= 0 : (t.change ?? 0) >= 0,
    line: t.line,
  });
  const { accounts: a, deposits: dep, loans: l } = d;
  const jars = d.methods.jars?.saved ?? 0;
  const out: Change[] = [];
  if (a.known && d.methods.budget !== 'none')
    out.push(
      row(
        {
          id: 'accounts',
          name: tr('dashboard.onAccounts'),
          note: jars
            ? tr('dashboard.inJars', { amount: whole(jars) })
            : a.skipped
              ? tr('dashboard.skipped', { count: a.skipped })
              : tr('dashboard.balanceToday'),
          amount: a.balance,
          link: '/accounts',
        },
        a,
      ),
    );
  if (dep && on('saving'))
    out.push(
      row(
        {
          id: 'deposits',
          name: tr('dashboard.onDeposits'),
          note: tr('dashboard.depositsToday'),
          amount: dep.value,
          link: '/accounts',
        },
        dep,
      ),
    );
  if (l && on('loans'))
    out.push(
      row(
        {
          id: 'loans',
          name: tr('common.loans'),
          note: l.balance > 0 ? tr('dashboard.leftToPay') : tr('dashboard.paidOff'),
          amount: l.balance,
          link: '/loans',
        },
        l,
        true,
      ),
    );
  return out;
}

/** One named and signed change of the card of investments. */
export interface Fact {
  id: 'session' | 'month' | 'result';
  label: string;
  amount: string;
  note: string;
  tone: 'up' | 'down' | 'none';
}

const signedWhole = (x: number) => money(Math.round(x), { digits: 0, sign: true });
const toneOf = (x: number) => (Math.round(x) > 0 ? 'up' : Math.round(x) < 0 ? 'down' : 'none');

/** The changes of the investments that are known: the last session, this month and the whole result. */
export function portfolioFacts(i: NonNullable<Dashboard['investments']>): Fact[] {
  const out: Fact[] = [];
  if (i.session) {
    const { change, pct, date } = i.session;
    out.push({
      id: 'session',
      label: tr('investments.lastSession'),
      amount: signedWhole(change),
      note: pct === null ? day(date) : `${percent(pct, { sign: true })}, ${day(date)}`,
      tone: toneOf(change),
    });
  }
  if (i.change !== null)
    out.push({
      id: 'month',
      label: tr('dashboard.monthResult'),
      amount: signedWhole(i.change),
      note: '',
      tone: toneOf(i.change),
    });
  if (i.result)
    out.push({
      id: 'result',
      label: tr('investments.resultSinceStart'),
      amount: signedWhole(i.result.amount),
      note: i.result.share === null ? '' : percent(i.result.share, { sign: true }),
      tone: toneOf(i.result.amount),
    });
  return out;
}

/** A card of the dashboard: the pillar it belongs to and whether it shows before anyone arranges them. */
export interface CardDef {
  id: string;
  label: string;
  feature?: FeatureId;
  visible: boolean;
  /** Where a layout saved before the card existed gets it: right after this card. */
  after?: string;
  /** Its place on a computer: the main column, the column beside it, or across both. */
  place: 'main' | 'side' | 'across';
}

export const CARDS: CardDef[] = [
  { id: 'budget', label: tr('dashboard.toSpend'), feature: 'saving', visible: true, place: 'main' },
  {
    id: 'portfolio',
    label: tr('common.investments'),
    feature: 'investing',
    visible: true,
    after: 'budget',
    place: 'across',
  },
  { id: 'todo', label: tr('dashboard.toDo'), visible: true, place: 'side' },
  { id: 'ahead', label: tr('dashboard.ahead'), feature: 'saving', visible: true, place: 'side' },
  { id: 'changes', label: tr('dashboard.changes'), visible: true, place: 'across' },
  {
    id: 'recent',
    label: tr('dashboard.latestTransactions'),
    feature: 'saving',
    visible: false,
    place: 'across',
  },
];
/** The name of a card in "Customize": without a budget the main card holds the accounts. */
export const cardLabel = (c: CardDef, budgeting: boolean) =>
  c.id === 'budget' && !budgeting ? tr('dashboard.onAccounts') : c.label;

/** Cards that became one, "What has changed". */
const JOINED = ['investments', 'loans', 'savings', 'accounts'];

/** A layout saved before some cards were joined: the joined one takes the first of their places. */
export function upgraded(saved: DashboardLayout | null): DashboardLayout | null {
  const first = saved?.order.find((id) => JOINED.includes(id));
  if (!saved || first === undefined || saved.order.includes('changes')) return saved;
  const old = saved.order.filter((id) => JOINED.includes(id));
  const kept = (ids: string[]) => ids.filter((id) => !JOINED.includes(id));
  return {
    order: kept(saved.order.map((id) => (id === first ? 'changes' : id))),
    hidden: [...kept(saved.hidden), ...(old.every((id) => saved.hidden.includes(id)) ? ['changes'] : [])],
  };
}

export interface Placed {
  card: CardDef;
  shown: boolean;
}

/**
 * Cards in the saved order; a card the saved layout does not know yet goes right after its `after` card, else
 * last, as visible as by default.
 */
export function arrange(cards: CardDef[], layout: DashboardLayout | null): Placed[] {
  const saved = upgraded(layout);
  const order = saved?.order ?? [];
  const all = cards
    .filter((c) => order.includes(c.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const card of cards.filter((c) => !order.includes(c.id))) {
    const at = all.findIndex((c) => c.id === card.after);
    all.splice(at < 0 ? all.length : at + 1, 0, card);
  }
  return all.map((card) => ({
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

/**
 * The order on a computer: the cards of the side column after the main card move up right behind it, so they stay
 * beside it and the cards across both columns come below them.
 */
export function wide(ids: string[]): string[] {
  const place = (id: string) => CARDS.find((c) => c.id === id)?.place;
  const main = ids.findIndex((id) => place(id) === 'main');
  if (main < 0) return ids;
  const after = ids.slice(main + 1);
  const sides = after.filter((id) => place(id) === 'side');
  return [...ids.slice(0, main + 1), ...sides, ...after.filter((id) => place(id) !== 'side')];
}

export const toLayout = (placed: Placed[]): DashboardLayout => ({
  order: placed.map((p) => p.card.id),
  hidden: placed.filter((p) => !p.shown).map((p) => p.card.id),
});
