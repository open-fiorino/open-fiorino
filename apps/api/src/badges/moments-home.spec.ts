import { describe, expect, it } from 'vitest';
import type { MomentId } from './catalogue.js';
import type { Earned } from './engine.js';
import { type HomeFacts, homeMoments, type Jar, personMoments, type PersonFacts } from './moments-home.js';
import type { MonthMoney } from './rules.js';

const NONE: HomeFacts = {
  today: '2026-12-20',
  people: [],
  months: [],
  plans: [],
  jars: [],
  wealth: [],
  debts: {},
};
const on = (all: Earned[], badge: MomentId) => all.filter((e) => e.badge === badge).map((e) => e.on);
const home = (f: Partial<HomeFacts>, badge: MomentId) => on(homeMoments({ ...NONE, ...f }), badge);

const month = (m: string, expenses: number, more: Partial<MonthMoney> = {}): MonthMoney => ({
  month: m,
  income: 0,
  expenses,
  ...more,
});
const QUARTER = ['2026-01', '2026-02', '2026-03'].map((m) => month(m, 5000));
const at = (m: string, bank: number | null, invested = 0) => ({ month: m, day: `${m}-28`, bank, invested });
const person = (id: number, since = '2026-01-10') => ({ id, since });
const jar = (more: Partial<Jar>): Jar => ({
  made: '2026-01-01',
  target: 1000,
  initial: 0,
  moves: [],
  ...more,
});
const put = (date: string, amount: number, by: number | null = 1) => ({ date, amount, by });

describe('moments of the home', () => {
  it('gives nothing to a home without data', () => {
    expect(homeMoments(NONE)).toEqual([]);
  });

  it('withinPlan, planKept and calmDecember: finished months without an envelope over its plan', () => {
    const plans = (...months: string[]) => months.map((m) => ({ month: m, kept: true }));
    expect(home({ plans: plans('2026-01', '2026-03') }, 'withinPlan')).toEqual([]);
    expect(home({ plans: plans('2026-01', '2026-03', '2026-05') }, 'withinPlan')).toEqual(['2026-05-31']);
    expect(home({ plans: plans('2026-01', '2026-03', '2026-05') }, 'planKept')).toEqual([]);
    expect(home({ plans: plans('2026-01', '2026-02', '2026-03') }, 'planKept')).toEqual(['2026-03-31']);
    expect(home({ plans: plans('2025-12') }, 'calmDecember')).toEqual(['2025-12-31']);
    expect(home({ plans: plans('2026-12') }, 'calmDecember')).toEqual([]);
    expect(home({ plans: [{ month: '2025-12', kept: false }] }, 'calmDecember')).toEqual([]);
  });

  it('betterTogether: a second person comes', () => {
    const people = [person(1), person(2, '2026-02-01'), person(3, '2026-03-01')];
    expect(home({ people: [person(1)] }, 'betterTogether')).toEqual([]);
    expect(home({ people }, 'betterTogether')).toEqual(['2026-02-01']);
  });

  it('sharedGoal: two people put money into one jar', () => {
    const by = (a: number | null, b: number | null) =>
      home({ jars: [jar({ moves: [put('2026-02-01', 5, a), put('2026-02-03', 5, b)] })] }, 'sharedGoal');
    expect(by(1, 1)).toEqual([]);
    expect(by(1, null)).toEqual([]);
    expect(by(1, 2)).toEqual(['2026-02-03']);
    const apart = [jar({ moves: [put('2026-02-01', 5, 1)] }), jar({ moves: [put('2026-02-01', 5, 2)] })];
    expect(home({ jars: apart }, 'sharedGoal')).toEqual([]);
  });

  it('wealth: banks and investments together, not known balances only make it wait', () => {
    expect(home({ wealth: [at('2026-01', 9_999)] }, 'tenThousand')).toEqual([]);
    expect(home({ wealth: [at('2026-01', 9_000), at('2026-02', 9_000, 1_000)] }, 'tenThousand')).toEqual([
      '2026-02-28',
    ]);
    expect(home({ wealth: [at('2026-01', null, 500_000)] }, 'hundredThousand')).toEqual([]);
    expect(home({ wealth: [at('2026-01', 400_000, 600_000)] }, 'million')).toEqual(['2026-01-28']);
  });

  it('yearOfFreedom: twelve months of spending', () => {
    const with_ = (sum: number) =>
      home({ months: QUARTER, wealth: [at('2026-03', 0, sum)] }, 'yearOfFreedom');
    expect(with_(59_999)).toEqual([]);
    expect(with_(60_000)).toEqual(['2026-03-28']);
  });

  it('aboveDebts: more than all loans, where there is one', () => {
    const wealth = [at('2026-03', 100_000)];
    expect(home({ wealth, debts: { '2026-03-28': 100_000 } }, 'aboveDebts')).toEqual([]);
    expect(home({ wealth, debts: { '2026-03-28': 99_999 } }, 'aboveDebts')).toEqual(['2026-03-28']);
    expect(home({ wealth, debts: {} }, 'aboveDebts')).toEqual([]);
  });

  it('halfSaved: half of the income of a month kept', () => {
    expect(home({ months: [month('2026-01', 5001, { income: 10_000 })] }, 'halfSaved')).toEqual([]);
    expect(home({ months: [month('2026-01', 5000, { income: 10_000 })] }, 'halfSaved')).toEqual([
      '2026-01-31',
    ]);
    expect(home({ months: [month('2026-01', 0)] }, 'halfSaved')).toEqual([]);
  });

  it('goalMet: a jar that reached its goal is emptied for it', () => {
    const jars = (...moves: Jar['moves']) => home({ jars: [jar({ moves })] }, 'goalMet');
    expect(jars(put('2026-02-01', 999), put('2026-03-01', -999))).toEqual([]);
    expect(jars(put('2026-02-01', 1000), put('2026-03-01', -500))).toEqual([]);
    expect(jars(put('2026-02-01', 1000), put('2026-03-01', -950))).toEqual(['2026-03-01']);
  });
});

const ME: PersonFacts = {
  today: '2026-12-26',
  child: false,
  since: '2026-06-01',
  jars: [],
  setAside: [],
};
const mine = (f: Partial<PersonFacts>, badge: MomentId) => on(personMoments({ ...ME, ...f }), badge);

describe('moments of a person', () => {
  it('gives nothing to someone without data', () => {
    expect(personMoments(ME)).toEqual([]);
  });

  it('a child gets the moment of a jar of their own and no other', () => {
    const jars = [{ firstDeposit: '2026-06-05' }];
    const all = personMoments({ ...ME, child: true, jars, since: '2025-01-01' });
    expect(all).toEqual([{ badge: 'childsJar', level: 1, on: '2026-06-05' }]);
    expect(mine({ jars }, 'childsJar')).toEqual([]);
    expect(mine({ child: true, jars: [{ firstDeposit: null }] }, 'childsJar')).toEqual([]);
  });

  it('christmasGift and anniversary', () => {
    const gift = (date: string) => mine({ setAside: [{ date, amount: 1 }] }, 'christmasGift');
    expect(gift('2025-12-23')).toEqual([]);
    expect(gift('2025-12-24')).toHaveLength(1);
    expect(gift('2025-12-26')).toHaveLength(1);
    expect(gift('2025-12-27')).toEqual([]);
    expect(mine({ since: '2025-12-27' }, 'anniversary')).toEqual([]);
    expect(mine({ since: '2025-12-26' }, 'anniversary')).toEqual(['2026-12-26']);
  });
});
