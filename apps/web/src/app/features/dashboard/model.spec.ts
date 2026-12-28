import { describe, expect, it } from 'vitest';
import { weekday } from '../../ui';
import type { DueReminder } from '../../core/reminders';
import {
  arrange,
  CARDS,
  portfolioFacts,
  wide,
  type CardDef,
  changes,
  type Dashboard,
  dayText,
  headline,
  move,
  SHOWN,
  type Tile,
  tilesOf,
  type Todo,
  todos,
  toLayout,
  withBadges,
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
    loans: x.loans ?? null,
    todo: { uncategorized: 0, noEnvelope: 0, noPrices: [], ...x.todo },
  }) as Dashboard;
const due = (key: string, kind: DueReminder['kind'], day: string): DueReminder => ({
  key,
  kind,
  day,
  text: `Przypomnienie ${key}`,
  link: '/bills',
  action: 'Zobacz',
  seen: false,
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
      'W 2 kopertach za dużo: 109 zł',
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
      note: 'Koperta 3, Koperta 1',
      action: 'Dołóż',
      reminders: ['envelope:1', 'envelope:3'],
    });
    // Who only looks is not asked to change anything.
    expect(texts(x, reminders, false)).toEqual(texts(x, reminders).slice(0, 5));
    expect(todos(base(x), reminders, false)[0]!.action).toBe('Zobacz');
  });

  it('opens the one envelope over its amount; put off, it is gone', () => {
    const x = { budget: { envelopes: [tile(7, -66.1)] } };
    const [row] = todos(base(x), [due('envelope:7', 'envelope', '2026-12-25')], true);
    expect(row).toMatchObject({ text: 'Koperta 7: za dużo o 67\u00a0zł', query: { envelope: '7' } });
    expect(texts(x)).toEqual([]);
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

  it('keeps a reminder without a link as it is', () => {
    const own = { ...due('own:1', 'own', '2026-12-25'), link: null, action: null };
    expect(todos(base(), [own], true)).toEqual([
      { key: 'own:1', text: 'Przypomnienie own:1', reminders: ['own:1'] },
    ]);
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

describe('what the crest adds to things to do', () => {
  const row = (key: string): Todo => ({ key, text: key });
  const news = {
    text: 'Ważna chwila: Pierwsza inwestycja',
    picture: { kind: 'rule', name: 'patience' },
    open: 'firstPurchase-1',
  } as const;
  const rule: RuleState = {
    id: 'spreadRisk',
    met: null,
    now: { known: true, met: false, share: 0.7, kinds: 3, biggest: 0.14 },
    hidden: false,
  };

  it('puts the news in the last of the rows shown first, so two urgent ones stay above', () => {
    const keys = (n: number) =>
      withBadges(
        Array.from({ length: n }, (_, i) => row(`r${i}`)),
        news,
        null,
      ).map((t) => t.key);
    expect(keys(0)).toEqual(['badges']);
    expect(keys(1)).toEqual(['r0', 'badges']);
    expect(keys(3)).toEqual(['r0', 'r1', 'badges', 'r2']);
    expect(SHOWN).toBe(3);
    const [, , item] = withBadges([row('a'), row('b')], news, null);
    expect(item).toMatchObject({
      link: '/crest',
      query: { open: 'firstPurchase-1' },
      action: 'Zobacz',
      badge: 'news',
    });
  });

  it('ends the list with the closest rule, leading to its screen and put off as a reminder is', () => {
    const list = withBadges([row('a')], null, { rule, key: 'rule:spread-risk' });
    expect(list.map((t) => t.key)).toEqual(['a', 'rule:spread-risk']);
    expect(list[1]).toMatchObject({
      text: 'Najbliższa zasada: Rozłożone ryzyko',
      link: '/investments/assets',
      query: { view: 'mix' },
      action: 'Skład',
      reminders: ['rule:spread-risk'],
      badge: 'closest',
    });
    expect(list[1]!.note!.replace(/\s/g, ' ')).toBe('Największa spółka to 14% portfela, zasada mówi o 10%');
  });
});
