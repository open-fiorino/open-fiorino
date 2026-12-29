import { tr } from '../../core/i18n';
import { longMonth, money, plural } from '../../ui';

export type Budget = 'envelopes' | '503020' | 'none';
/** `bills`: payments, an add-on only without a budget. */
export type AddOn = 'jars' | 'payFirst' | 'week52' | 'bills';
export type MethodId = Budget | AddOn;
export type Kind = 'need' | 'want';

export interface Methods {
  budget: Budget;
  needs: number;
  wants: number;
  jars: boolean;
  /** Payments without a budget; with one they are always there. */
  bills: boolean;
  payFirst: boolean;
  payFirstPercent: number;
  payFirstDay: number;
  payFirstDone: string | null;
  week52: boolean;
  week52Start: string | null;
  week52Down: boolean;
  week52Done: number[];
}

export interface SplitTotals {
  from: string;
  to: string;
  ratio: { needs: number; wants: number };
  income: number;
  needs: number;
  wants: number;
  saved: number;
  plan: { needs: number; wants: number; saved: number };
}

export interface Week52 {
  week: number | null;
  amount: number | null;
  done: boolean;
  finished: boolean;
  saved: number;
  weeksDone: number;
  total: number;
}

export interface PayFirst {
  income: number;
  amount: number;
  due: boolean;
  done: boolean;
}

export interface JarTotals {
  count: number;
  saved: number;
  target: number;
  monthly: number;
  late: number;
}

export interface Overview {
  day: string;
  methods: Methods;
  envelopes: {
    count: number;
    amount: number;
    spent: number;
    left: number;
    unassigned: number;
    /** Money to distribute; null for a child. */
    pool: number | null;
  };
  split: SplitTotals;
  jars: JarTotals;
  payFirst: PayFirst;
  week52: Week52;
}

export interface CategoryKind {
  id: number | null;
  name: string;
  kind: Kind;
  guessed: boolean;
  spent: number;
}

export interface MonthShare {
  month: string;
  income: number;
  saved: number;
  share: number | null;
  inProgress: boolean;
}

export interface SplitMonth extends Omit<SplitTotals, 'ratio'> {
  month: string;
  ratio: { needs: number; wants: number };
  active: boolean;
  categories: CategoryKind[];
  months: MonthShare[];
}

export interface Jar {
  id: number;
  name: string;
  /** Null: no goal. */
  target: number | null;
  /** The amount set for every month from this one on. */
  monthly: number;
  start: string;
  due: string | null;
  initial: number;
  /** With the amount of this month. */
  saved: number;
  savedThisMonth: number;
  left: number | null;
  done: boolean;
  finish: string | null;
  late: number;
  overdue: boolean;
  needed: number | null;
  /** The person the jar is for; null for the whole household. */
  userId: number | null;
  person: string | null;
  canChange: boolean;
}

/** Whether a jar reaches its goal at this pace, in a sentence; empty for one without a goal. */
export function pace(j: Pick<Jar, 'target' | 'done' | 'finish' | 'late' | 'overdue' | 'due'>): string {
  if (j.target === null) return '';
  if (j.done) return tr('savings.goalReached');
  if (j.overdue) return tr('savings.goalOverdue');
  if (!j.finish) return tr('savings.goalStandsStill');
  const when = tr('savings.goalIn', { month: longMonth(j.finish) });
  if (!j.due) return when;
  return `${when} ${
    j.late ? tr('savings.goalLate', { late: plural(j.late, 'common.monthCount') }) : tr('savings.goalInTime')
  }`;
}

/** One sentence for a jar that will not make it, best with what to put aside; empty for one on time. */
export function behind(
  j: Pick<Jar, 'target' | 'done' | 'finish' | 'late' | 'overdue' | 'due' | 'needed' | 'monthly'>,
): string {
  if (j.target === null || j.done) return '';
  if (j.needed !== null && j.due)
    return tr('savings.toBeOnTime', {
      due: longMonth(j.due),
      needed: money(j.needed),
      more: money(j.needed - j.monthly),
    });
  if (j.overdue) return tr('savings.goalOverdue');
  if (!j.finish) return tr('savings.goalStandsStill');
  return j.due ? '' : tr('savings.goalIn', { month: longMonth(j.finish) });
}

export interface JarList {
  day: string;
  items: Jar[];
  totals: JarTotals;
}

export interface MethodInfo {
  id: MethodId;
  name: string;
  short: string;
  one: string;
  forWho: string;
  changes: string[];
  why: string;
}

export const BUDGETS: (MethodInfo & { id: Budget })[] = [
  {
    id: 'envelopes',
    name: tr('savings.envelopesName'),
    short: tr('savings.envelopesLead'),
    one: tr('savings.envelopesHow'),
    forWho: tr('savings.envelopesWhen'),
    changes: [tr('savings.envelopesPoint1'), tr('savings.envelopesPoint2')],
    why: tr('savings.envelopesWhy'),
  },
  {
    id: '503020',
    name: '50/30/20',
    short: tr('savings.splitLead'),
    one: tr('savings.splitHow'),
    forWho: tr('savings.splitWhen'),
    changes: [tr('savings.splitPoint1'), tr('savings.splitPoint2')],
    why: tr('savings.splitWhy'),
  },
  {
    id: 'none',
    name: tr('savings.noneName'),
    short: tr('savings.noneLead'),
    one: tr('savings.noneHow'),
    forWho: tr('savings.noneWhen'),
    changes: [tr('savings.nonePoint1'), tr('savings.nonePoint2')],
    why: tr('savings.noneWhy'),
  },
];

export const ADD_ONS: (MethodInfo & { id: AddOn })[] = [
  {
    id: 'jars',
    name: tr('savings.jarsName'),
    short: tr('savings.jarsMethodLead'),
    one: tr('savings.jarsHow'),
    forWho: tr('savings.jarsWhen'),
    changes: [tr('savings.jarsPoint1'), tr('savings.jarsPoint2')],
    why: tr('savings.jarsWhy'),
  },
  {
    id: 'payFirst',
    name: tr('savings.payFirstName'),
    short: tr('savings.payFirstLead'),
    one: tr('savings.payFirstHow'),
    forWho: tr('savings.payFirstWhen'),
    changes: [tr('savings.payFirstPoint1'), tr('savings.payFirstPoint2')],
    why: tr('savings.payFirstWhy'),
  },
  {
    id: 'week52',
    name: tr('savings.weeksName'),
    short: tr('savings.weeksLead'),
    one: tr('savings.weeksHow'),
    forWho: tr('savings.weeksWhen'),
    changes: [tr('savings.weeksPoint1'), tr('savings.weeksPoint2')],
    why: tr('savings.weeksWhy'),
  },
];

/** Payments: part of any budget, an add-on of its own without one; never in the quiz. */
export const BILLS: MethodInfo & { id: 'bills' } = {
  id: 'bills',
  name: tr('savings.billsName'),
  short: tr('savings.billsLead'),
  one: tr('savings.billsHow'),
  forWho: tr('savings.billsWhen'),
  changes: [tr('savings.billsPoint1'), tr('savings.billsPoint2')],
  why: tr('savings.billsWhy'),
};

export const METHODS: MethodInfo[] = [...BUDGETS, ...ADD_ONS, BILLS];
const methodName = (id: MethodId) => METHODS.find((m) => m.id === id)!.name;
export const isBudget = (id: MethodId): id is Budget => BUDGETS.some((b) => b.id === id);

/** The add-ons offered on the settings: payments too, while there is no budget. */
export const addOnsOf = (m: Pick<Methods, 'budget'>) => (m.budget === 'none' ? [...ADD_ONS, BILLS] : ADD_ONS);

/** The add-ons that are on and stay on without a budget, unless unticked when switching. */
export const keptAddOns = (m: Pick<Methods, AddOn>) => ADD_ONS.filter((a) => m[a.id]);

/** The change to no budget: payments as ticked, and an unticked add-on that is on goes off. */
export function noBudgetBody(
  m: Pick<Methods, AddOn>,
  keep: Partial<Record<AddOn, boolean>>,
): Record<string, unknown> {
  const off = keptAddOns(m).filter((a) => keep[a.id] === false);
  return { budget: 'none', bills: !!keep.bills, ...Object.fromEntries(off.map((a) => [a.id, false])) };
}

export const PRESETS = [
  { needs: 50, wants: 30, label: '50/30/20', note: tr('savings.ratioClassic') },
  { needs: 60, wants: 20, label: '60/20/20', note: tr('savings.ratioNeeds') },
  { needs: 70, wants: 20, label: '70/20/10', note: tr('savings.ratioFixedCosts') },
];

/** `50/30/20` or the household's own split. */
export const ratioName = (r: { needs: number; wants: number }) =>
  `${r.needs}/${r.wants}/${100 - r.needs - r.wants}`;

/** What is switched on, in words: the budget method and the add-ons */
export function enabled(m: Pick<Methods, 'budget' | AddOn>): string[] {
  return [
    methodName(m.budget),
    ...addOnsOf(m)
      .filter((a) => m[a.id])
      .map((a) => a.name),
  ];
}

export interface Question {
  text: string;
  answers: { label: string; points: Partial<Record<MethodId, number>> }[];
}

export const QUESTIONS: Question[] = [
  {
    text: tr('savings.quizMonthEnd'),
    answers: [
      { label: tr('savings.quizLittle'), points: { envelopes: 2 } },
      { label: tr('savings.quizSome'), points: { '503020': 2, payFirst: 1 } },
      { label: tr('savings.quizRegular'), points: { jars: 2, week52: 1 } },
    ],
  },
  {
    text: tr('savings.quizTime'),
    answers: [
      { label: tr('savings.quizFiveMinutes'), points: { '503020': 2, payFirst: 2 } },
      { label: tr('savings.quizWeekly'), points: { week52: 2, envelopes: 1 } },
      { label: tr('savings.quizDetailed'), points: { envelopes: 2 } },
    ],
  },
  {
    text: tr('savings.quizGoal'),
    answers: [
      { label: tr('savings.quizStopOverspending'), points: { envelopes: 2 } },
      { label: tr('savings.quizSaveForGoal'), points: { jars: 3 } },
      { label: tr('savings.quizHabit'), points: { payFirst: 2, week52: 2 } },
    ],
  },
];

/** The method with most points from the answers (answer index per question); ties go to the earlier one. */
export function recommend(answers: number[]): MethodId {
  const score = new Map<MethodId, number>();
  answers.forEach((a, q) => {
    const points = Object.entries(QUESTIONS[q]?.answers[a]?.points ?? {}) as [MethodId, number][];
    for (const [id, p] of points) score.set(id, (score.get(id) ?? 0) + p);
  });
  let best: MethodId = 'envelopes';
  for (const m of METHODS) if ((score.get(m.id) ?? 0) > (score.get(best) ?? 0)) best = m.id;
  return best;
}

/** The 52 weeks in four quarters of 13, with their amounts. */
export function weeks(down: boolean) {
  return [0, 1, 2, 3].map((q) => {
    const items = Array.from({ length: 13 }, (_, i) => {
      const week = q * 13 + i + 1;
      return { week, amount: (down ? 53 - week : week) * 10 };
    });
    return { items, sum: items.reduce((s, w) => s + w.amount, 0) };
  });
}
