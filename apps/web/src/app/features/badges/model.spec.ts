import { type Badge, drawnLevel, filtered, levelOf, progress, shelves } from './model';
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
