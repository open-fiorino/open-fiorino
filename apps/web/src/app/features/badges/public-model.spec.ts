import { pickable, type ProfileSettings, signed, toggled } from './public-model';

describe('what an invitation shows', () => {
  it('lets the person pick only from the groups switched on', () => {
    const s = {
      badges: true,
      homeBadges: false,
      has: [
        { id: 'firstPurchase', level: 1, home: false },
        { id: 'betterTogether', level: 1, home: true },
      ],
    } as unknown as ProfileSettings;
    expect(pickable(s).map((b) => b.id)).toEqual(['firstPurchase']);
    expect(pickable({ ...s, homeBadges: true })).toHaveLength(2);
  });

  it('adds a moment at the end, takes it away, and stops at six', () => {
    expect(toggled(['betterTogether'], 'firstPurchase')).toEqual(['betterTogether', 'firstPurchase']);
    expect(toggled(['betterTogether', 'firstPurchase'], 'betterTogether')).toEqual(['firstPurchase']);
    const six = ['betterTogether', 'firstBond', 'firstEtf', 'goalMet', 'doubled', 'anniversary'] as const;
    expect(toggled([...six], 'firstPurchase')).toBeNull();
    expect(toggled([...six], 'doubled')).toHaveLength(5);
  });

  it('draws the level others are told, never with a lock', () => {
    expect(signed({ id: 'investingYears', level: 2, home: false })).toEqual({
      id: 'investingYears',
      level: 2,
      home: false,
      private: false,
    });
  });
});
