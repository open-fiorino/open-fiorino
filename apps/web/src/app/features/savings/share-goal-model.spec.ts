import { describe, expect, it } from 'vitest';
import { type GoalCardData, goalView } from './share-goal-model';

const nb = (s: string) => s.replace(/\s/g, ' ');

const GOAL: GoalCardData = {
  name: 'Poduszka',
  start: '2025-01',
  month: '2026-12',
  due: null,
  share: 0.7299,
  shares: [0, 0.1, 0.4, 0.7299],
  done: false,
  finish: '2027-09',
  reached: null,
  amounts: null,
};

describe('goal card', () => {
  it('shows the share of the goal, the way so far and the month at this pace', () => {
    const v = goalView(GOAL, 'Poduszka');
    expect(v.frame.title).toBe('Poduszka');
    expect(v.frame.number).toBe('72%');
    expect(v.frame.note).toBe('celu');
    expect(v.frame.facts).toEqual([
      ['Odkładam od', '23\u00a0miesięcy'],
      ['W tym tempie cel osiągnę', 'we wrześniu 2027'],
    ]);
    expect(v.goal.values).toEqual(GOAL.shares);
    expect(v.goal.goal).toBe(1);
    expect(v.goal.ahead).toEqual({ months: 9, label: 'wrz 2027' });
    expect(v.goal.start).toBe('sty 2025');
  });

  it('counts the number along the way in a film, cut down like the share', () => {
    const v = goalView(GOAL, 'Poduszka');
    expect(v.count(0)).toBe('0%');
    expect(v.count(0.5)).toBe('25%');
    expect(v.count(1)).toBe(v.frame.number);
    const a = goalView(
      { ...GOAL, amounts: { target: 10000, saved: 7299, path: [0, 1000, 4000, 7299], left: 2701 } },
      'Poduszka',
    );
    expect(nb(a.count(0.5))).toBe('2 500 zł');
    expect(a.count(1)).toBe(a.frame.number);
  });

  it('leaves out the month and the dotted way without a steady pace', () => {
    const v = goalView({ ...GOAL, finish: null, due: '2027-06' }, 'Poduszka');
    expect(v.goal.ahead).toBeUndefined();
    expect(v.frame.facts[1]).toEqual(['Do celu brakuje', '28%']);
    expect(v.frame.note).toBe('celu, termin: czerwiec 2027');
    expect(v.alt).not.toMatch(/osiągnę/);
  });

  it('says when a reached goal was reached and draws no way ahead', () => {
    const v = goalView(
      { ...GOAL, share: 1.05, shares: [0, 0.6, 1.05], done: true, finish: null, reached: '2026-02' },
      'Poduszka',
    );
    expect(v.frame.number).toBe('105%');
    expect(v.frame.facts[1]).toEqual(['Cel osiągnięty', 'w lutym 2026']);
    expect(v.goal.ahead).toBeUndefined();
  });

  it('puts the name typed for the picture on the card, or the jar name when it is empty', () => {
    expect(goalView(GOAL, 'Na wakacje').frame.title).toBe('Na wakacje');
    expect(goalView(GOAL, '  ').frame.title).toBe('Poduszka');
    expect(goalView(GOAL, 'Na wakacje').alt).toMatch(/^Na wakacje:/);
  });

  it('shows amounts only when they come, with the target under the number', () => {
    const v = goalView(
      {
        ...GOAL,
        start: '2026-12',
        amounts: { target: 36000, saved: 26276.4, path: [0, 26276.4], left: 9723.6 },
      },
      'Poduszka',
    );
    expect(nb(v.frame.number)).toBe('26 276 zł');
    expect(nb(v.frame.note!)).toBe('z 36 000 zł');
    expect(v.frame.facts[0]).toEqual(['Odkładam od', 'tego miesiąca']);
    expect(v.goal.goal).toBe(36000);
    expect(nb(v.goal.axis(36000))).toBe('36 tys.');
    expect(nb(v.goal.axis(0))).toBe('0 zł');
  });

  it('says what is missing in amounts without a pace and draws the axis in percent without them', () => {
    const amounts = { target: 1000, saved: 100, path: [100, 100], left: 900 };
    const v = goalView({ ...GOAL, finish: null, amounts }, 'Poduszka');
    expect(v.frame.facts[1]![0]).toBe('Do celu brakuje');
    expect(nb(v.frame.facts[1]![1])).toBe('900 zł');
    expect(
      nb(goalView({ ...GOAL, finish: null, amounts: { ...amounts, left: null } }, 'x').frame.facts[1]![1]),
    ).toBe('0 zł');
    expect(goalView(GOAL, 'x').goal.axis(0.5)).toBe('50%');
  });

  it('leaves the month out of a reached goal when it is not known', () => {
    const v = goalView({ ...GOAL, done: true, share: 1, finish: null, reached: null }, 'x');
    expect(v.frame.facts[1]).toEqual(['Cel osiągnięty', '']);
    expect(v.alt).toBe('x: odłożone 100% celu. Cel osiągnięty.');
  });
});
