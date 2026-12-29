import { describe, expect, it } from 'vitest';
import { addOnsOf, behind, enabled, keptAddOns, noBudgetBody, ratioName, recommend, weeks } from './model';

describe('recommend', () => {
  it('picks the method with most points', () => {
    expect(recommend([2, 0, 1])).toBe('jars');
    expect(recommend([1, 0, 0])).toBe('503020');
    expect(recommend([0, 2, 0])).toBe('envelopes');
    expect(recommend([2, 1, 2])).toBe('week52');
    expect(recommend([])).toBe('envelopes');
    expect(recommend([9, 9, 9, 9, 9, 9, 9, 9])).toBe('envelopes');
  });
});

describe('names', () => {
  it('names the split and what is switched on', () => {
    expect(ratioName({ needs: 60, wants: 25 })).toBe('60/25/15');
    expect(enabled({ budget: '503020', jars: true, payFirst: false, week52: true, bills: true })).toEqual([
      '50/30/20',
      'Skarbonki celowe',
      'Wyzwanie 52 tygodni',
    ]);
    expect(enabled({ budget: 'none', jars: false, payFirst: false, week52: false, bills: true })).toEqual([
      'Bez budżetu',
      'Płatności',
    ]);
  });
});

describe('no budget', () => {
  const on = { jars: true, payFirst: false, week52: true, bills: false };
  it('offers payments as an add-on only without a budget', () => {
    expect(addOnsOf({ budget: 'envelopes' }).map((a) => a.id)).toEqual(['jars', 'payFirst', 'week52']);
    expect(addOnsOf({ budget: 'none' }).map((a) => a.id)).toEqual(['jars', 'payFirst', 'week52', 'bills']);
  });
  it('keeps the add-ons that are on', () => {
    expect(keptAddOns(on).map((a) => a.id)).toEqual(['jars', 'week52']);
  });
  it('switches off only what was unticked, and payments as ticked', () => {
    expect(noBudgetBody(on, { jars: true, week52: true })).toEqual({ budget: 'none', bills: false });
    expect(noBudgetBody(on, { jars: false, week52: true, payFirst: false, bills: true })).toEqual({
      budget: 'none',
      bills: true,
      jars: false,
    });
  });
  it('never recommends no budget or payments', () => {
    for (const a of [0, 1, 2])
      for (const b of [0, 1, 2])
        for (const c of [0, 1, 2]) expect(['none', 'bills']).not.toContain(recommend([a, b, c]));
  });
});

describe('weeks', () => {
  it('adds up to 13 780 zł either way', () => {
    for (const down of [false, true]) {
      const q = weeks(down);
      expect(q.reduce((s, x) => s + x.sum, 0)).toBe(13780);
    }
    expect(weeks(true)[0].items[0].amount).toBe(520);
  });
});

describe('a jar that falls behind', () => {
  const jar = {
    target: 6000,
    done: false,
    finish: '2028-03',
    late: 4,
    overdue: false,
    due: '2027-11',
    needed: 540,
    monthly: 400,
  };
  it('says in one sentence how much to put aside, and nothing when it is on time', () => {
    expect(behind(jar).replace(/\s/g, ' ')).toBe(
      'Żeby zdążyć (listopad 2027), odkładaj 540,00 zł co miesiąc, czyli o 140,00 zł więcej.',
    );
    expect(behind({ ...jar, needed: null, late: 0 })).toBe('');
    expect(behind({ ...jar, target: null })).toBe('');
    expect(behind({ ...jar, done: true })).toBe('');
  });
  it('says what is known without a day or without deposits', () => {
    expect(behind({ ...jar, needed: null, due: null })).toBe('W tym tempie cel: marzec 2028.');
    expect(behind({ ...jar, needed: null, finish: null })).toBe('Bez wpłat cel się nie zbliża.');
    expect(behind({ ...jar, needed: null, overdue: true })).toContain('Termin minął');
  });
});
