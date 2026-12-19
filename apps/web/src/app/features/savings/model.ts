export type Budget = 'envelopes' | '503020';
export type AddOn = 'jars' | 'payFirst' | 'week52';
export type MethodId = Budget | AddOn;
export type Kind = 'need' | 'want';

export interface Methods {
  budget: Budget;
  needs: number;
  wants: number;
  jars: boolean;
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
    hasPlan: boolean;
    plan: number;
    spent: number;
    left: number;
    unassigned: number;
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
  target: number;
  monthly: number;
  start: string;
  due: string;
  initial: number;
  saved: number;
  savedThisMonth: number;
  left: number;
  done: boolean;
  shouldBe: number;
  finish: string | null;
  late: number;
  overdue: boolean;
  needed: number | null;
  /** The person the jar is for; null for the whole household. */
  userId: number | null;
  person: string | null;
  canChange: boolean;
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

export const BUDGETS: MethodInfo[] = [
  {
    id: 'envelopes',
    name: 'Koperty',
    short: 'Wiadomo, na co jest każda złotówka',
    one: 'Wydajecie tylko to, co jest w kopercie.',
    forWho: 'Gdy pieniądze „rozchodzą się” pod koniec miesiąca.',
    changes: ['Pulpit: „Do wydania” z planu kopert', 'Wydatki bez koperty widać osobno'],
    why: 'Koperty od razu pokazują, ile jeszcze można wydać, i pomagają nie przekraczać planu.',
  },
  {
    id: '503020',
    name: '50/30/20',
    short: 'Trzy proste proporcje wydatków',
    one: 'Potrzeby 50%, zachcianki 30%, odkładanie 20% wpływów.',
    forWho: 'Gdy wystarczy prosta zasada bez rozpisywania kategorii.',
    changes: ['Kategorie w dwóch grupach: potrzeby i zachcianki', 'Pulpit: trzy paski zamiast kopert'],
    why: 'Wystarczy kilka minut w miesiącu, a trzy liczby łatwo zapamiętać.',
  },
];

export const ADD_ONS: MethodInfo[] = [
  {
    id: 'jars',
    name: 'Skarbonki celowe',
    short: 'Po trochu na znane wydatki',
    one: 'Co miesiąc stała kwota na większy cel z terminem.',
    forWho: 'Wakacje, prezenty, ubezpieczenie auta, poduszka finansowa.',
    changes: ['Cel z kwotą i terminem', 'Podpowiedź, czy zdążycie i ile dołożyć'],
    why: 'Odkładanie na konkretny cel: skarbonka pokaże, kiedy go osiągniecie.',
  },
  {
    id: 'payFirst',
    name: 'Najpierw odłóż',
    short: 'Odkładanie zaraz po wypłacie',
    one: 'Stały procent wpływów odkładany w dniu wypłaty.',
    forWho: 'Przy stałych wpływach, oszczędzanie „z automatu”.',
    changes: ['Przypomnienie z kwotą na Pulpicie od dnia wypłaty', 'Odhaczenie, gdy pieniądze są odłożone'],
    why: 'Nawyk bez pilnowania budżetu: odkładanie zaraz po wypłacie.',
  },
  {
    id: 'week52',
    name: 'Wyzwanie 52 tygodni',
    short: 'Co tydzień 10 zł więcej',
    one: '10 zł, 20 zł, … aż do 520 zł w 52. tygodniu.',
    forWho: 'Na start, małymi krokami.',
    changes: ['Kalendarz 52 tygodni', 'Przypomnienie na Pulpicie co tydzień'],
    why: 'Małe kroki co tydzień budują nawyk, a postęp widać od pierwszego tygodnia.',
  },
];

export const METHODS = [...BUDGETS, ...ADD_ONS];
export const methodName = (id: MethodId) => METHODS.find((m) => m.id === id)!.name;
export const isBudget = (id: MethodId): id is Budget => id === 'envelopes' || id === '503020';

export const PRESETS = [
  { needs: 50, wants: 30, label: '50/30/20', note: 'Klasyczny' },
  { needs: 60, wants: 20, label: '60/20/20', note: 'Więcej na potrzeby' },
  { needs: 70, wants: 20, label: '70/20/10', note: 'Wysokie koszty stałe' },
];

/** `50/30/20` or the household's own split. */
export const ratioName = (r: { needs: number; wants: number }) =>
  `${r.needs}/${r.wants}/${100 - r.needs - r.wants}`;

/** What is switched on, in words: `Koperty`, `Skarbonki celowe`, … */
export function enabled(m: Pick<Methods, 'budget' | AddOn>): string[] {
  return [methodName(m.budget), ...ADD_ONS.filter((a) => m[a.id as AddOn]).map((a) => a.name)];
}

export interface Question {
  text: string;
  answers: { label: string; points: Partial<Record<MethodId, number>> }[];
}

export const QUESTIONS: Question[] = [
  {
    text: 'Jak zwykle wygląda koniec miesiąca?',
    answers: [
      { label: 'Zostaje mało albo nic', points: { envelopes: 2 } },
      { label: 'Coś zostaje, ale nie wiadomo ile', points: { '503020': 2, payFirst: 1 } },
      { label: 'Odkładamy regularnie', points: { jars: 2, week52: 1 } },
    ],
  },
  {
    text: 'Ile czasu chcecie na to poświęcać?',
    answers: [
      { label: '5 minut w miesiącu', points: { '503020': 2, payFirst: 2 } },
      { label: 'Chwilę co tydzień', points: { week52: 2, envelopes: 1 } },
      { label: 'Lubimy mieć wszystko rozpisane', points: { envelopes: 2 } },
    ],
  },
  {
    text: 'Na czym najbardziej Wam zależy?',
    answers: [
      { label: 'Przestać wydawać więcej, niż planujemy', points: { envelopes: 2 } },
      { label: 'Odłożyć na konkretny cel', points: { jars: 3 } },
      { label: 'Zbudować nawyk oszczędzania', points: { payFirst: 2, week52: 2 } },
    ],
  },
];

/** The method with most points from the answers (answer index per question); ties go to the earlier one. */
export function recommend(answers: number[]): MethodId {
  const score = new Map<MethodId, number>();
  answers.forEach((a, q) => {
    for (const [id, p] of Object.entries(QUESTIONS[q]?.answers[a]?.points ?? {})) {
      score.set(id as MethodId, (score.get(id as MethodId) ?? 0) + (p ?? 0));
    }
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

/** Months between two `YYYY-MM`. */
export function monthsBetween(a: string, b: string): number {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  return n(b) - n(a);
}

export const today = () => new Date().toLocaleDateString('sv-SE');
