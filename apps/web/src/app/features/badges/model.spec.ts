import {
  type Badge,
  drawnLevel,
  drawnMonths,
  filtered,
  levelOf,
  levelText,
  pointsText,
  progress,
  shelves,
} from './model';
import { BADGE_TEXTS } from './texts';

const badge = (more: Partial<Badge>): Badge => ({
  id: 'firstStep',
  section: 'start',
  home: false,
  private: false,
  points: [10],
  levels: [null],
  before: false,
  ...more,
});

describe('badges on their screen', () => {
  it('draws the level reached, or the first one still to earn', () => {
    expect(drawnLevel({ levels: [null, null, null] })).toBe(1);
    expect(drawnLevel({ levels: ['2026-01-01', '2026-02-01', null] })).toBe(2);
    expect(levelOf({ levels: ['2026-01-01', null] })).toBe(1);
  });

  it('says what is reached and what comes next, with points', () => {
    const names = ['1 rok', '5 lat', '10 lat'];
    const years = (n: number) =>
      badge({ points: [25, 50, 100], levels: names.map((_, i) => (i < n ? '2026-01-01' : null)) });
    expect([0, 1, 3].map((n) => levelText(years(n), names))).toEqual([
      'Następny: 1 rok',
      '1 rok, następny: 5 lat',
      '10 lat',
    ]);
    expect([0, 2].map((n) => pointsText(years(n)))).toEqual(['0 z 175 pkt', '75 z 175 pkt']);
    expect(pointsText(badge({}))).toBe('10 pkt');
    expect(pointsText(badge({ points: [0] }))).toBe('bez punktów');
    expect(pointsText(badge({ before: true, levels: ['2026-01-01'] }))).toBe('bez punktów');
  });

  it('leaves out years of a streak without a month, and all but the last three until asked', () => {
    const but = (count: number, done: number[]) => ({
      count,
      missed: Array.from({ length: count }, (_, i) => i).filter((i) => !done.includes(i)),
    });
    expect(drawnMonths({ count: 0, missed: [] })).toEqual({ count: 0, missed: [], more: false });
    // One month in the first year, five empty years, three months in the last, unfinished one.
    const long = drawnMonths(but(76, [0, 73, 74, 75]));
    expect(long.count).toBe(16);
    expect(long.missed).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(long.more).toBe(false);
    // An empty year at the end goes too.
    expect(drawnMonths(but(24, [0])).count).toBe(12);
    const five = { count: 58, missed: [] };
    expect(drawnMonths(five)).toEqual({ count: 34, missed: [], more: true });
    expect(drawnMonths(five, true)).toEqual({ count: 58, missed: [], more: true });
  });

  it('keeps own badges apart from those of the home, earned ones first', () => {
    const all = [
      badge({ id: 'firstStep' }),
      badge({ id: 'firstPurchase', levels: ['2026-01-01'] }),
      badge({ id: 'team', section: 'home', home: true }),
    ];
    const [mine, home] = shelves(all);
    expect(mine!.sections[0]!.badges.map((b) => b.id)).toEqual(['firstPurchase', 'firstStep']);
    expect([mine!.got, mine!.all, home!.got, home!.all]).toEqual([1, 2, 0, 1]);
    expect(shelves([])).toEqual([]);
  });

  it('filters by whose they are and who sees them', () => {
    const all = [
      badge({ id: 'firstStep' }),
      badge({ id: 'million', home: true, private: true }),
      badge({ id: 'team', home: true }),
    ];
    const ids = (whose: string, seen: string) => filtered(all, whose, seen).map((b) => b.id);
    expect(ids('', '')).toHaveLength(3);
    expect(ids('home', '')).toEqual(['million', 'team']);
    expect(ids('home', 'open')).toEqual(['team']);
    expect(ids('mine', 'private')).toEqual([]);
  });

  it('fills the way to the next level of the crest', () => {
    expect(progress({ points: 100, crest: { level: 2, from: 100, next: 300 } })).toBe(0);
    expect(progress({ points: 200, crest: { level: 2, from: 100, next: 300 } })).toBe(0.5);
    expect(progress({ points: 9999, crest: { level: 6, from: 2200, next: null } })).toBe(1);
  });

  it('has a name and an explanation for every badge', () => {
    for (const [id, t] of Object.entries(BADGE_TEXTS)) {
      expect(t.name, id).not.toBe('');
      expect(t.how, id).toMatch(/\.$/);
    }
  });
});
