import { describe, expect, it } from 'vitest';
import { weekday } from '../../ui';
import type { DueReminder } from '../../core/reminders';
import {
  accountsCard,
  arrange,
  CARDS,
  cardLabel,
  portfolioFacts,
  wide,
  type CardDef,
  changes,
  type Dashboard,
  dayText,
  headline,
  move,
  nextPayment,
  type Tile,
  tilesOf,
  todos,
  toLayout,
  goodThings,
} from './model';
import type { RuleState } from '../badges/model';

const tile = (id: number, left: number, amount = 100): Tile => ({
  id,
  name: `Koperta ${id}`,
  color: 0,
  icon: 'food',
  amount,
  left,
  over: left < 0,
});
type Parts = { [K in keyof Dashboard]?: Partial<Dashboard[K]> };
/** The 25th of December, on pace: 700 left of 1,000. */
const base = (x: Parts = {}): Dashboard =>
  ({
    day: '2026-12-25',
    budget: {
      month: '2026-12',
      pool: 0,
      envelopes: [tile(1, 700, 1000)],
      amount: 1000,
      spent: 300,
      left: 700,
      perDay: 100.99,
      state: 'ok',
      days: Array.from({ length: 25 }, (_, i) => i * 12.5),
      previous: null,
      ...x.budget,
    },
    methods: { budget: 'envelopes', jars: null, payFirst: null, week52: null, ...x.methods },
    accounts: { count: 1, known: 1, skipped: 0, balance: 500, change: 10, line: [1, 2], ...x.accounts },
    investments: x.investments ?? null,
    deposits: x.deposits ?? null,
    loans: x.loans ?? null,
    todo: { uncategorized: 0, noEnvelope: 0, noPrices: [], ...x.todo },
  }) as Dashboard;
const due = (key: string, kind: DueReminder['kind'], day: string): DueReminder => ({
  key,
  kind,
  day,
  text: `Przypomnienie ${key}`,
  title: `Przypomnienie ${key}`,
  note: null,
  date: null,
  amount: null,
  link: '/bills',
  action: 'Zobacz',
});
const NONE = { envelopes: [], amount: 0, left: 0 };

describe('headline', () => {
  const says = (x: Parts, canWrite = true) => {
    const h = headline(base(x), canWrite);
    return [h.heading, h.amount, h.pill?.label ?? null, h.say].map((t) => t?.replace(/\s/g, ' ') ?? null);
  };
  it('tells what is left, rounded down, and how much a day', () => {
    expect(says({ budget: { left: 700.99 } })).toEqual([
      'Do wydania',
      '700 zł',
      'W tempie',
      '100 zł dziennie do końca grudnia',
    ]);
    expect(says({ budget: { state: 'fast', left: 175, perDay: 25 } })).toEqual([
      'Do wydania',
      '175 zł',
      'Za szybko',
      'Wystarczy, jeśli zejdziesz do 25 zł dziennie',
    ]);
    expect(says({ budget: { left: 0.4, perDay: 0.05 } })[3]).toBe('Wszystko w kopertach jest wydane');
  });
  it('over the plan it points at money to distribute, only to those who may give it', () => {
    const over = { state: 'over' as const, left: -120.2, pool: 1022.9 };
    expect(says({ budget: over })).toEqual([
      'Ponad plan',
      '121 zł',
      null,
      '1 022 zł czeka na podział, możesz z nich dołożyć',
    ]);
    const other = 'Tyle wydatki przekroczyły kwoty w kopertach';
    expect(says({ budget: over }, false)[3]).toBe(other);
    expect(says({ budget: { ...over, pool: -5 } })[3]).toBe(other);
    expect(says({ budget: { ...over, pool: null } })[3]).toBe(other);
  });
  it('without envelopes compares with the same day of the month before', () => {
    const spent = (previous: number[] | null) => says({ budget: { ...NONE, days: [10, 20], previous } });
    expect(spent([5, 177.2, 400])).toEqual([
      'Wydane w grudniu',
      '20 zł',
      null,
      '157 zł mniej niż w listopadzie o tej porze',
    ]);
    expect(spent([1])[3]).toBe('19 zł więcej niż w listopadzie o tej porze');
    expect(spent([1, 20.3])[3]).toBe('Tyle samo co w listopadzie o tej porze');
    expect(spent(null)[3]).toBe('od pierwszego dnia miesiąca do dziś');
    expect(says({ budget: { ...NONE, days: [], previous: null } })[1]).toBe('0 zł');
  });
});

describe('dayText', () => {
  const text = (x: Parts, i: number) => dayText(base(x), i).replace(/\s/g, ' ');
  it('gives the day, the spending and what it is compared with', () => {
    expect(text({}, 9)).toBe('10 grudnia: wydane 113 zł, równe tempo 323 zł');
    const none = { budget: { ...NONE, month: '2027-01', days: [4, 9], previous: [3] } };
    expect(text(none, 0)).toBe('1 stycznia: wydane 4 zł, w grudniu 3 zł');
    expect(text(none, 1)).toBe('2 stycznia: wydane 9 zł');
    expect(text(none, 5)).toBe('6 stycznia: wydane 0 zł');
  });
});

describe('tilesOf', () => {
  it('shows up to eight as they are', () => {
    const all = Array.from({ length: 8 }, (_, i) => tile(i, 90 - i));
    expect(tilesOf(all)).toEqual({ shown: all, more: 0 });
  });
  it('of more shows the seven closest to their end, those over their amount first', () => {
    const all = [90, 80, 70, -1, 60, -30, 50, 40, 30, 0].map((left, i) => tile(i, left));
    all.push(tile(99, 0, 0));
    const { shown, more } = tilesOf(all);
    expect(shown.map((e) => e.left)).toEqual([-30, -1, 0, 30, 40, 50, 60]);
    expect(more).toBe(4);
  });
});

describe('todos', () => {
  const texts = (x: Parts, list: DueReminder[] = [], canWrite = true) =>
    todos(base(x), list, canWrite).map((t) => t.text.replace(/\s/g, ' '));

  it('is empty when there is nothing to do', () => {
    expect(texts({})).toEqual([]);
  });

  it('puts envelopes first in one row, then reminders by date, saving, money to distribute and the data', () => {
    const x: Parts = {
      budget: { envelopes: [tile(1, -20.5), tile(2, 5), tile(3, -88)], pool: 1022.9 },
      methods: {
        payFirst: { amount: 1880.4, percent: 20, month: '2026-12' },
        week52: { amount: 40, week: 4 },
      } as Partial<Dashboard['methods']>,
      todo: { uncategorized: 3, noEnvelope: 4, noPrices: ['AAA', 'BBB'] },
    };
    const reminders = [
      due('late', 'own', '2026-12-24'),
      due('envelope:1', 'envelope', '2026-12-25'),
      due('early', 'pit', '2026-12-20'),
      due('envelope:3', 'envelope', '2026-12-25'),
    ];
    expect(texts(x, reminders)).toEqual([
      'Koperta 3, Koperta 1',
      'Przypomnienie early',
      'Przypomnienie late',
      'Odłóż 1 880 zł',
      'Odłóż 40 zł',
      '1 022 zł czeka na podział',
      '4 wydatki poza kopertami w tym miesiącu',
      'Bez aktualnych cen: AAA, BBB',
    ]);
    const [over] = todos(base(x), reminders, true);
    expect(over).toMatchObject({
      note: 'Za dużo o 109\u00a0zł',
      bad: true,
      icon: 'envelope',
      action: 'Więcej',
      reminders: ['envelope:1', 'envelope:3'],
    });
    expect(over!.query).toBeUndefined();
    // Who only looks is not asked to change anything, and steps of saving are not theirs to tick.
    expect(texts(x, reminders, false)).toEqual(texts(x, reminders).slice(0, 5));
    expect(todos(base(x), reminders, false)[0]!.action).toBe('Więcej');
  });

  it('opens the one envelope over its amount; without its reminder it is gone', () => {
    const x = { budget: { envelopes: [tile(7, -66.1)] } };
    const [row] = todos(base(x), [due('envelope:7', 'envelope', '2026-12-25')], true);
    expect(row).toMatchObject({ text: 'Koperta 7', note: 'Za dużo o 67\u00a0zł', query: { envelope: '7' } });
    expect(texts(x)).toEqual([]);
  });

  it('gives each reminder its drawing, its second line and one button', () => {
    const r = (kind: DueReminder['kind'], x: Partial<DueReminder> = {}) => ({
      ...due(`${kind}:1`, kind, '2026-12-24'),
      ...x,
    });
    const rows = todos(
      base(),
      [
        r('payment', { title: 'Prąd', date: '2026-12-28', amount: 186.4 }),
        r('loan', { title: 'Rata: Dom', date: '2026-12-26', amount: 2345, link: '/loans' }),
        r('own', { title: 'Oddać książki', date: '2026-12-24', link: null }),
        r('ike', { title: 'Ostatnie dni na IKE', date: '2026-12-31', link: '/investments/accounts' }),
        r('statement', { title: 'Wyciąg: Wspólne', note: 'Ostatni z 2 listopada', link: '/import' }),
        r('bank', { title: 'Bank: mBank', action: 'Odnów', link: '/import/bank' }),
        r('price', { title: 'Spółka', note: 'Kurs 101 zł', link: '/investments/assets/3' }),
      ],
      true,
    );
    const look = rows.map((t) => [t.text, t.note?.replace(/\s/g, ' '), t.icon, t.action, t.pillar]);
    expect(look).toEqual([
      ['Prąd', '186,40 zł, za 3 dni', 'payments', 'Zapłacone', 'saving'],
      ['Rata: Dom', '2 345,00 zł, jutro', 'loans', 'Zapłacone', 'debts'],
      ['Oddać książki', '24 gru', 'bell', 'Zrobione', null],
      ['Ostatnie dni na IKE', '31 gru, za 6 dni', 'limits', 'Więcej', 'investing'],
      ['Wyciąg: Wspólne', 'Ostatni z 2 listopada', 'file', 'Wgraj', 'saving'],
      ['Bank: mBank', undefined, 'bank', 'Odnów', 'saving'],
      ['Spółka', 'Kurs 101 zł', 'shares', 'Więcej', 'investing'],
    ]);
    expect(rows.map((t) => t.done ?? null)).toEqual([
      'reminder',
      'reminder',
      'reminder',
      null,
      null,
      null,
      null,
    ]);
    expect(rows[0]!.said).toBe('Zapłacone: Prąd');
    expect(rows[0]!.link).toBeUndefined();
    expect(rows[2]!.said).toBe('Zrobione: Oddać książki');
    expect(rows.map((t) => !!t.ends)).toEqual([false, false, false, false, false, false, true]);
  });

  it('ticks steps of saving here', () => {
    const x: Parts = { methods: { week52: { amount: 40, week: 4 } } as Partial<Dashboard['methods']> };
    expect(todos(base(x), [], true)[0]).toMatchObject({
      done: 'week52',
      action: 'Odłożone',
      said: 'Odłożone: Odłóż 40\u00a0zł',
      icon: 'safe',
    });
  });

  it('without envelopes asks for them and for categories of purchases', () => {
    const x = { budget: NONE, todo: { uncategorized: 12, noEnvelope: 4 } };
    expect(texts(x)).toEqual(['Ustal, ile chcesz wydawać', '12 wydatków bez kategorii']);
    expect(texts(x, [], false)).toEqual([]);
    expect(texts({ ...x, methods: { budget: '503020' } })).toEqual(['12 wydatków bez kategorii']);
  });

  it('says that too much was distributed, and asks for a balance when none is known', () => {
    expect(texts({ budget: { pool: -30.2 }, accounts: { known: 0, skipped: 1 } })).toEqual([
      'Rozdzielone za dużo o 31 zł',
      'Podaj saldo konta',
    ]);
    expect(texts({ budget: { pool: null } })).toEqual([]);
  });

  it('gives a thing without a day the icon of its screen and no second line', () => {
    const [row] = todos(base(), [{ ...due('x:1', 'pit', '2026-12-25'), link: null }], true);
    expect(row).toMatchObject({
      icon: 'taxes',
      pillar: 'investing',
      action: 'Więcej',
      link: undefined,
      note: undefined,
    });
  });
});

describe('changes', () => {
  const all = {
    investments: { value: 100, syncing: false, change: -5, line: [], session: null, result: null },
    loans: { count: 1, balance: 900, change: -50, line: [] },
  };
  const rows = (x: Parts, on = () => true) =>
    changes(base(x), on).map((c) => [c.id, c.note.replace(/\s/g, ' '), c.good]);
  it('has a row for accounts and loans, none for investments, and less debt is good news', () => {
    expect(rows(all)).toEqual([
      ['accounts', 'saldo dziś', true],
      ['loans', 'zostało do spłaty', true],
    ]);
  });
  it('has a row for deposits, after the accounts, while saving is on', () => {
    const deposits = { value: 10_041.27, change: 41.27, line: [10_000, 10_041.27] };
    expect(rows({ ...all, deposits })).toEqual([
      ['accounts', 'saldo dziś', true],
      ['deposits', 'wartość dziś z odsetkami', true],
      ['loans', 'zostało do spłaty', true],
    ]);
    expect(rows({ ...all, deposits }, () => false)).toEqual([['accounts', 'saldo dziś', true]]);
  });
  it('leaves out switched off pillars and accounts without a balance', () => {
    expect(rows({ ...all, accounts: { known: 0 } }, () => false)).toEqual([]);
  });
  it('says what is in jars, what was skipped and what is not known yet', () => {
    const jars = { saved: 5100, target: 9000 } as Dashboard['methods']['jars'];
    expect(rows({ methods: { jars } })[0]![1]).toBe('w tym 5 100 zł w skarbonkach');
    expect(rows({ accounts: { skipped: 2 } })[0]![1]).toBe('bez kont, których saldo nie jest znane: 2');
    const x = { loans: { count: 1, balance: 0, change: null, line: [] } };
    expect(rows(x).slice(1)).toEqual([['loans', 'spłacone', true]]);
  });
});

describe('weekday', () => {
  it('names the day', () => {
    expect(weekday('2026-12-22')).toBe('wtorek, 22 grudnia');
  });
});

describe('arrange', () => {
  const cards: CardDef[] = [
    { id: 'a', label: 'A', visible: true, place: 'main' },
    { id: 'b', label: 'B', feature: 'loans', visible: true, place: 'side' },
    { id: 'c', label: 'C', visible: false, place: 'across' },
  ];
  const ids = (p: ReturnType<typeof arrange>) => p.map((x) => `${x.card.id}${x.shown ? '' : '-'}`);

  it('keeps the default order and visibility without a saved layout', () => {
    expect(ids(arrange(cards, null))).toEqual(['a', 'b', 'c-']);
  });

  it('follows the saved order and puts a new card last, as visible as by default', () => {
    expect(ids(arrange(cards, { order: ['b', 'a'], hidden: ['a'] }))).toEqual(['b', 'a-', 'c-']);
  });

  it('skips cards of a switched off pillar when moving and keeps them in the saved order', () => {
    const placed = arrange(cards, null);
    const moved = move(placed, 'c', -1, (c) => c.feature !== 'loans');
    expect(ids(moved)).toEqual(['c-', 'b', 'a']);
    expect(toLayout(moved)).toEqual({ order: ['c', 'b', 'a'], hidden: ['c'] });
  });

  it('does not move past either end', () => {
    const placed = arrange(cards, null);
    expect(move(placed, 'a', -1, () => true)).toBe(placed);
    expect(move(placed, 'c', 1, () => true)).toBe(placed);
  });

  it('joins four older cards into one where the first of them stood', () => {
    const saved = (hidden: string[]) =>
      ids(
        arrange(CARDS, {
          order: ['todo', 'loans', 'budget', 'investments', 'recent', 'savings', 'accounts'],
          hidden,
        }),
      );
    expect(saved([])).toEqual(['todo', 'changes', 'budget', 'portfolio', 'recent', 'ahead']);
    expect(saved(['loans', 'savings', 'recent'])).toEqual([
      'todo',
      'changes',
      'budget',
      'portfolio',
      'recent-',
      'ahead',
    ]);
    expect(saved(['loans', 'savings', 'accounts', 'investments', 'todo', 'budget', 'recent'])).toEqual([
      'todo-',
      'changes-',
      'budget-',
      'portfolio',
      'recent-',
      'ahead',
    ]);
  });
  it('gives a layout saved before the card of investments that card right after the first one', () => {
    const now = { order: ['changes', 'budget', 'todo', 'ahead', 'recent'], hidden: ['changes'] };
    expect(toLayout(arrange(CARDS, now))).toEqual({
      order: ['changes', 'budget', 'portfolio', 'todo', 'ahead', 'recent'],
      hidden: ['changes'],
    });
    const moved = { order: ['todo', 'ahead', 'changes', 'budget', 'recent'], hidden: ['recent'] };
    expect(ids(arrange(CARDS, moved))).toEqual([
      'todo',
      'ahead',
      'changes',
      'budget',
      'portfolio',
      'recent-',
    ]);
    const hidden = { order: ['budget', 'todo', 'ahead', 'changes', 'recent'], hidden: ['budget', 'recent'] };
    expect(ids(arrange(CARDS, hidden))).toEqual([
      'budget-',
      'portfolio',
      'todo',
      'ahead',
      'changes',
      'recent-',
    ]);
    const saved = {
      order: ['todo', 'portfolio', 'budget', 'ahead', 'changes', 'recent'],
      hidden: ['portfolio'],
    };
    expect(toLayout(arrange(CARDS, saved))).toEqual(saved);
    expect(ids(arrange(CARDS, { order: ['budget'], hidden: [] }))).toEqual([
      'budget',
      'portfolio',
      'todo',
      'ahead',
      'changes',
      'recent-',
    ]);
  });
});

describe('wide', () => {
  it('puts the side column right after the main card and the rest below', () => {
    expect(wide(['budget', 'portfolio', 'todo', 'ahead', 'changes'])).toEqual([
      'budget',
      'todo',
      'ahead',
      'portfolio',
      'changes',
    ]);
    expect(wide(['portfolio', 'todo', 'changes', 'budget', 'ahead'])).toEqual([
      'portfolio',
      'todo',
      'changes',
      'budget',
      'ahead',
    ]);
    expect(wide(['portfolio', 'todo', 'changes'])).toEqual(['portfolio', 'todo', 'changes']);
  });
});

describe('portfolioFacts', () => {
  type Investments = NonNullable<Dashboard['investments']>;
  const i: Investments = {
    value: 1_234_567.4,
    syncing: false,
    line: [1, 2],
    change: -1520.6,
    session: { date: '2026-12-23', change: 210.5, pct: 0.0123 },
    result: { amount: 45_000.2, share: 0.0412 },
  };
  const facts = (x: Partial<Investments>) =>
    portfolioFacts({ ...i, ...x }).map((f) => [f.id, f.amount, f.note, f.tone]);
  it('names and signs each change, in zloty and percent', () => {
    expect(facts({}).map((f) => f.map((x) => String(x).replace(/\s/g, ' ')))).toEqual([
      ['session', '+211 zł', '+1,2%, 23 gru 2026', 'up'],
      ['month', '−1 521 zł', '', 'down'],
      ['result', '+45 000 zł', '+4,1%', 'up'],
    ]);
  });
  it('leaves out what is not known instead of a zero', () => {
    expect(facts({ session: null, change: null, result: null })).toEqual([]);
    expect(facts({ session: { date: '2026-12-23', change: 0, pct: null }, change: 0.2 })[0]![3]).toBe('none');
  });
});

describe('one good thing at the bottom of things to do', () => {
  const news = {
    title: 'Pierwsza inwestycja',
    line: 'Nowe osiągnięcie',
    pillar: 'investing',
    open: 'firstPurchase-1',
  } as const;
  const lower = {
    month: '2026-11',
    before: '2026-10',
    spent: 2588,
    previous: 3000,
    less: 412,
    key: 'spending:2026-11',
  };
  const rule: RuleState = {
    id: 'spreadRisk',
    met: null,
    now: { known: true, met: false, share: 0.7, kinds: 3, biggest: 0.14 },
    hidden: false,
  };
  const closest = { rule, key: 'rule:spread-risk' };

  it('goes from the news of the crest to lower spending to the closest rule', () => {
    expect(goodThings(news, lower, closest).map((g) => g.kind)).toEqual(['news', 'spending', 'rule']);
    expect(goodThings(null, null, closest).map((g) => g.kind)).toEqual(['rule']);
    expect(goodThings(null, null, null)).toEqual([]);
  });

  it('opens the crest at the news', () => {
    expect(goodThings(news, null, null)[0]).toMatchObject({
      key: 'badges',
      icon: 'badge',
      pillar: 'investing',
      title: 'Pierwsza inwestycja',
      line: 'Nowe osiągnięcie',
      link: '/crest',
      query: { open: 'firstPurchase-1' },
    });
  });

  it('says how much less the last month was, with the chart of saving, and opens its spending', () => {
    const [g] = goodThings(null, lower, null);
    expect(g!.title.replace(/\s/g, ' ')).toBe('W listopadzie 412 zł mniej');
    expect(g).toMatchObject({
      key: 'spending:2026-11',
      icon: 'chart',
      pillar: 'saving',
      line: 'Wydaliście mniej niż w październiku',
      link: '/transactions',
      query: { from: '2026-11-01', to: '2026-11-30', kind: 'expense' },
    });
  });

  it('shows the closest rule with a target in the colour of its screen, what is missing, and leads there', () => {
    const [g] = goodThings(null, null, closest);
    expect(g).toMatchObject({
      key: 'rule:spread-risk',
      title: 'Blisko zasady: Rozłożone ryzyko',
      icon: 'target',
      pillar: 'investing',
      link: '/investments/assets',
      query: { view: 'mix' },
    });
    expect(g!.line.replace(/\s/g, ' ')).toBe('Największa spółka to 14% portfela, zasada mówi o 10%');
  });
});

describe('nextPayment', () => {
  const next = (date: string, loanId: number | null = null) => ({
    name: 'Czynsz',
    date,
    amount: 890,
    estimated: false,
    billId: loanId === null ? 1 : null,
    loanId,
  });
  it('is the first payment whose reminder is still to come', () => {
    const d = {
      ...base(),
      ahead: { next: [next('2026-12-27'), next('2027-01-02', 4)], income: null, amount: 0 },
    };
    expect(nextPayment(d, [])).toMatchObject({ date: '2027-01-02', loan: true });
    expect(nextPayment(d, ['loan'])).toBeNull();
    expect(nextPayment({ ...d, ahead: { ...d.ahead, next: [] } }, [])).toBeNull();
  });
});

describe('accountsCard', () => {
  const item = (id: number) => ({
    id,
    name: `Konto ${id}`,
    currency: 'PLN',
    balance: id * 100,
    pln: id * 100,
  });
  const none = { budget: 'none' } as Partial<Dashboard['methods']>;
  const nb = (x: string) => x.replace(/\s/g, ' ');

  it('has the sum, the change of the month and every account up to five', () => {
    const c = accountsCard(
      base({ methods: none, accounts: { balance: 1500.6, change: 10.4, items: [1, 2].map(item) } }),
    );
    expect(nb(c.amount)).toBe('1 501 zł');
    expect(c.pill).toEqual({ kind: 'ok', label: expect.stringMatching(/^\+10.zł w grudniu$/) });
    expect(c.note).toBe('');
    expect(c.shown.map((a) => a.id)).toEqual([1, 2]);
    expect(c.more).toBe(false);
  });

  it('shows five accounts and leads to the rest', () => {
    const c = accountsCard(base({ accounts: { items: [1, 2, 3, 4, 5, 6].map(item) } }));
    expect(c.shown).toHaveLength(5);
    expect(c.more).toBe(true);
  });

  it('has no pill without a known change and a quiet one when money left', () => {
    expect(accountsCard(base({ accounts: { items: [], change: null } })).pill).toBeNull();
    expect(accountsCard(base({ accounts: { items: [], change: -20 } })).pill?.kind).toBe('neutral');
  });

  it('says what is in jars and what was skipped', () => {
    const jars = { saved: 5100, target: 9000 } as Dashboard['methods']['jars'];
    expect(nb(accountsCard(base({ methods: { jars }, accounts: { items: [] } })).note)).toBe(
      'w tym 5 100 zł w skarbonkach',
    );
    expect(accountsCard(base({ accounts: { items: [], skipped: 2 } })).note).toBe(
      'bez kont, których saldo nie jest znane: 2',
    );
  });

  it('leaves the accounts out of the changes, as the main card has them', () => {
    const loans = { count: 1, balance: 1000, change: -10, line: [] };
    expect(changes(base({ methods: none, loans }), () => true).map((c) => c.id)).toEqual(['loans']);
  });

  it('names the main card after the accounts without a budget', () => {
    const card = CARDS.find((c) => c.id === 'budget')!;
    expect(cardLabel(card, true)).toBe('Do wydania');
    expect(cardLabel(card, false)).toBe('Na kontach');
    expect(
      cardLabel(
        CARDS.find((c) => c.id === 'todo')!,
        false,
      ),
    ).toBe('Do zrobienia');
  });
});
