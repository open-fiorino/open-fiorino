import { describe, expect, it } from 'vitest';
import type { BadgeId } from './catalogue.js';
import type { Earned } from './engine.js';
import {
  type HomeFacts,
  homeBadges,
  type Jar,
  type MonthMoney,
  personBadges,
  type PersonFacts,
  usualSpending,
} from './rules-home.js';

const NONE: HomeFacts = {
  today: '2026-12-20',
  people: [],
  pillars: [],
  accounts: [],
  months: [],
  plans: [],
  firstPlan: null,
  fresh: [],
  jars: [],
  quiet: [],
  ended: [],
  wealth: [],
  debts: {},
  summaries: [],
  copied: null,
  retirement: [],
};
const on = (all: Earned[], badge: BadgeId) => all.filter((e) => e.badge === badge).map((e) => e.on);
const home = (f: Partial<HomeFacts>, badge: BadgeId) => on(homeBadges({ ...NONE, ...f }), badge);

const month = (m: string, expenses: number, more: Partial<MonthMoney> = {}): MonthMoney => ({
  month: m,
  income: 0,
  expenses,
  loose: 0,
  count: 20,
  ...more,
});
const QUARTER = ['2026-01', '2026-02', '2026-03'].map((m) => month(m, 5000));
const at = (m: string, bank: number | null, invested = 0) => ({ month: m, day: `${m}-28`, bank, invested });
const person = (id: number, since = '2026-01-10', more = {}) => ({
  id,
  since,
  child: false,
  badges: 0,
  ...more,
});
const jar = (more: Partial<Jar>): Jar => ({
  made: '2026-01-01',
  target: 1000,
  initial: 0,
  moves: [],
  ...more,
});
const put = (date: string, amount: number, by: number | null = 1) => ({ date, amount, by });

describe('badges of the home', () => {
  it('gives nothing to a home without data', () => {
    expect(homeBadges(NONE)).toEqual([]);
  });

  it('usual spending needs three full months', () => {
    expect(usualSpending(QUARTER, '2026-03')).toBe(5000);
    expect(usualSpending(QUARTER, '2026-02')).toBeNull();
  });

  it('cushion: savings in banks for 1, 3 and 6 months of spending', () => {
    const with_ = (bank: number | null) =>
      home({ months: QUARTER, wealth: [at('2026-03', bank, 90_000)] }, 'cushion');
    expect(with_(4999)).toEqual([]);
    expect(with_(5000)).toHaveLength(1);
    expect(with_(15_000)).toHaveLength(2);
    expect(with_(30_000)).toHaveLength(3);
    expect(with_(null)).toEqual([]);
    expect(home({ months: QUARTER.slice(1), wealth: [at('2026-03', 99_000)] }, 'cushion')).toEqual([]);
  });

  it('setAside: money in all jars together at any time', () => {
    const jars = [jar({ initial: 600 }), jar({ moves: [put('2026-02-01', 399.99)] })];
    expect(home({ jars }, 'setAside')).toEqual([]);
    jars[1]!.moves.push(put('2026-03-01', 0.01), put('2026-04-01', -400));
    expect(home({ jars }, 'setAside')).toEqual(['2026-03-01']);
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

  it('complete: data in every pillar that is on', () => {
    expect(home({ pillars: ['2026-01-02', null] }, 'complete')).toEqual([]);
    expect(home({ pillars: ['2026-01-02', '2026-03-04', '2026-02-01'] }, 'complete')).toEqual(['2026-03-04']);
  });

  it('betterTogether, fullHouse and team: people who live there', () => {
    const people = [person(1), person(2, '2026-02-01'), person(3, '2026-03-01')];
    expect(home({ people: [person(1)] }, 'betterTogether')).toEqual([]);
    expect(home({ people }, 'betterTogether')).toEqual(['2026-02-01']);
    expect(home({ people }, 'fullHouse')).toEqual([]);
    expect(home({ people: [...people, person(4, '2026-04-01')] }, 'fullHouse')).toEqual(['2026-04-01']);
    const some = [person(1, '2026-01-01', { badges: 2 }), person(2)];
    expect(home({ people: some }, 'team')).toEqual([]);
    expect(home({ people: some.map((p) => ({ ...p, badges: 1 })) }, 'team')).toEqual(['2026-12-20']);
    expect(home({ people: [person(1, '2026-01-01', { badges: 9 })] }, 'team')).toEqual([]);
  });

  it('sharedAccount and everyoneOwn: only where there is someone to share with', () => {
    const two = [person(1), person(2)];
    const shared = { owner: null, since: '2026-05-01' };
    const own = { owner: 1, since: '2026-06-01' };
    expect(home({ people: [person(1)], accounts: [shared] }, 'sharedAccount')).toEqual([]);
    expect(home({ people: two, accounts: [shared, own] }, 'sharedAccount')).toEqual(['2026-05-01']);
    expect(home({ people: two, accounts: [shared, own] }, 'everyoneOwn')).toEqual([]);
    expect(home({ people: two, accounts: [own] }, 'everyoneOwn')).toEqual(['2026-06-01']);
    expect(home({ people: two }, 'everyoneOwn')).toEqual([]);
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

  it('familyMeeting: two people open the summary of the same month', () => {
    const saw = (m: string, by: number) => ({ month: m, by, on: '2026-12-0' + by });
    expect(home({ summaries: [saw('2026-11', 1), saw('2026-10', 2)] }, 'familyMeeting')).toEqual([]);
    expect(home({ summaries: [saw('2026-11', 1), saw('2026-11', 2)] }, 'familyMeeting')).toEqual([
      '2026-12-02',
    ]);
  });

  it('sharedFuture: two people with an IKE or an IKZE', () => {
    const has = (owner: number, since: string) => ({ owner, since });
    expect(home({ retirement: [has(1, '2026-01-01'), has(1, '2026-02-01')] }, 'sharedFuture')).toEqual([]);
    expect(home({ retirement: [has(1, '2026-01-01'), has(2, '2026-02-01')] }, 'sharedFuture')).toEqual([
      '2026-02-01',
    ]);
  });

  it('monthPlan, backup, freshData', () => {
    expect(home({ firstPlan: '2026-04-01', copied: '2026-05-05' }, 'monthPlan')).toEqual(['2026-04-01']);
    expect(home({ copied: '2026-05-05' }, 'backup')).toEqual(['2026-05-05']);
    const fresh = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
    expect(home({ fresh: fresh.slice(1) }, 'freshData')).toEqual([]);
    expect(home({ fresh }, 'freshData')).toEqual(['2026-06-30']);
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

  it('subscriptionEnded, weekWithoutSpending, allSorted, halfSaved', () => {
    expect(home({ ended: ['2026-05-05', '2026-04-04'] }, 'subscriptionEnded')).toEqual(['2026-04-04']);
    const days = (n: number) =>
      Array.from({ length: n }, (_, i) => `2026-03-${String(i + 28).padStart(2, '0')}`);
    const week = [...days(4), '2026-04-01', '2026-04-02', '2026-04-03'];
    expect(home({ quiet: week }, 'weekWithoutSpending')).toEqual(['2026-04-03']);
    expect(home({ quiet: week.filter((d) => d !== '2026-03-30') }, 'weekWithoutSpending')).toEqual([]);
    expect(home({ months: [month('2026-01', 10, { loose: 1 })] }, 'allSorted')).toEqual([]);
    expect(home({ months: [month('2026-01', 10, { count: 9 })] }, 'allSorted')).toEqual([]);
    expect(home({ months: [month('2026-01', 10)] }, 'allSorted')).toEqual(['2026-01-31']);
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
  firstFile: null,
  invited: [],
  secondStep: null,
  yearReview: null,
  jars: [],
  setAside: [],
  transfers: [],
  incomes: [],
  balances: [],
  guarantee: 425_000,
};
const mine = (f: Partial<PersonFacts>, badge: BadgeId) => on(personBadges({ ...ME, ...f }), badge);

describe('badges of a person', () => {
  it('gives nothing to someone without data', () => {
    expect(personBadges(ME)).toEqual([]);
  });

  it('firstStep, goodAdvice, yearReview, safeSignIn', () => {
    expect(mine({ firstFile: '2026-06-02' }, 'firstStep')).toEqual(['2026-06-02']);
    expect(mine({ invited: ['2026-08-02', '2026-07-02'] }, 'goodAdvice')).toEqual(['2026-07-02']);
    expect(mine({ yearReview: '2026-07-02' }, 'yearReview')).toEqual(['2026-07-02']);
    expect(mine({ secondStep: '2026-07-02' }, 'safeSignIn')).toEqual(['2026-07-02']);
  });

  it('a child gets the badge for a jar of their own and no other', () => {
    const jars = [{ made: '2026-06-02', mine: true, dated: true, firstDeposit: '2026-06-05' }];
    const all = personBadges({ ...ME, child: true, jars, firstFile: '2026-06-02', yearReview: '2026-07-02' });
    expect(all).toEqual([{ badge: 'childsJar', level: 1, on: '2026-06-05' }]);
    expect(mine({ jars }, 'childsJar')).toEqual([]);
    expect(mine({ child: true, jars: [{ ...jars[0]!, firstDeposit: null }] }, 'childsJar')).toEqual([]);
    expect(mine({ jars }, 'goalWithDate')).toEqual(['2026-06-02']);
  });

  it('saveFirst: within three days of the pay, not of a small income', () => {
    const incomes = [
      { date: '2026-06-10', amount: 7000 },
      { date: '2026-06-20', amount: 50 },
    ];
    const at_ = (date: string) => mine({ incomes, setAside: [{ date, amount: 100 }] }, 'saveFirst');
    expect(at_('2026-06-13')).toEqual(['2026-06-13']);
    expect(at_('2026-06-14')).toEqual([]);
    expect(at_('2026-06-09')).toEqual([]);
    expect(at_('2026-06-21')).toEqual([]);
    expect(mine({ incomes, transfers: [{ date: '2026-06-10', amount: 100 }] }, 'saveFirst')).toHaveLength(1);
    expect(mine({ setAside: [{ date: '2026-06-13', amount: 100 }] }, 'saveFirst')).toEqual([]);
  });

  it('withinGuarantee: each bank on its own, and every balance known', () => {
    const b = (bank: string, balance: number | null) => ({ bank, balance, on: '2026-12-01' });
    expect(mine({ balances: [b('A', 425_000), b('B', 425_000)] }, 'withinGuarantee')).toEqual(['2026-12-26']);
    expect(mine({ balances: [b('A', 425_000), b('A', 1)] }, 'withinGuarantee')).toEqual([]);
    expect(mine({ balances: [b('A', 10), b('B', null)] }, 'withinGuarantee')).toEqual([]);
    expect(mine({ balances: [b('A', 10)], guarantee: null }, 'withinGuarantee')).toEqual([]);
    expect(mine({ balances: [b('A', 0)] }, 'withinGuarantee')).toEqual([]);
  });

  it('secret ones: christmasGift, perfectZero, anniversary', () => {
    const gift = (date: string) => mine({ setAside: [{ date, amount: 1 }] }, 'christmasGift');
    expect(gift('2025-12-23')).toEqual([]);
    expect(gift('2025-12-24')).toHaveLength(1);
    expect(gift('2025-12-26')).toHaveLength(1);
    expect(gift('2025-12-27')).toEqual([]);
    const zero = (balance: number | null) =>
      mine({ balances: [{ bank: 'A', balance, on: '2026-12-01' }] }, 'perfectZero');
    expect(zero(3000)).toEqual(['2026-12-01']);
    expect([zero(3000.01), zero(0), zero(-1000), zero(null)].flat()).toEqual([]);
    expect(mine({ since: '2025-12-27' }, 'anniversary')).toEqual([]);
    expect(mine({ since: '2025-12-26' }, 'anniversary')).toEqual(['2026-12-26']);
  });
});
