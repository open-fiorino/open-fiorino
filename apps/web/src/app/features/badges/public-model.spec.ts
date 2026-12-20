import { levelOf } from './model';
import { pickable, type ProfileSettings, signed, toggled } from './public-model';

describe('the public profile', () => {
  it('lets the person pick only from the groups switched on', () => {
    const s = {
      badges: true,
      homeBadges: false,
      has: {
        badges: [
          { id: 'firstStep', level: 1, home: false },
          { id: 'team', level: 1, home: true },
        ],
        streaks: false,
      },
    } as unknown as ProfileSettings;
    expect(pickable(s).map((b) => b.id)).toEqual(['firstStep']);
    expect(pickable({ ...s, homeBadges: true })).toHaveLength(2);
  });

  it('adds a badge at the end, takes it away, and stops at six', () => {
    expect(toggled(['team'], 'firstStep')).toEqual(['team', 'firstStep']);
    expect(toggled(['team', 'firstStep'], 'team')).toEqual(['firstStep']);
    const six = ['team', 'backup', 'complete', 'collector', 'balance', 'yearReview'] as const;
    expect(toggled([...six], 'firstStep')).toBeNull();
    expect(toggled([...six], 'balance')).toHaveLength(5);
  });

  it('draws the level others are told', () => {
    expect(levelOf(signed({ id: 'investingYears', level: 2, home: false }))).toBe(2);
  });
});
