import { describe, expect, it } from 'vitest';
import { GONE, JOINED, MOMENT_IDS, RULE_IDS } from './catalogue.js';

/** Every badge of the catalogue before the crest of five rules, as the badge draft lists them. */
const BEFORE =
  `cushion setAside withinPlan investingYears paidIn retirement severalBaskets shorterLoan paidOffLoan
savedInterest firstStep complete brokerAccount firstPurchase firstDividend firstBond firstEtf betterTogether fullHouse
sharedAccount sharedGoal everyoneOwn childsJar familyMeeting team ikeAccount ikzeAccount okiAccount ppkAccount futureSet
sharedFuture fullIke fullIkze threeYears twoBrokers preciousMetal threeRegions threeCurrencies calmPart withinGuarantee
collector fourParts noDominance balance monthPlan goalWithDate yearReview backup safeSignIn saveFirst freshData planKept
rocketMonth greenYear greenStreak doubled tenTimes backFromBottom newPeak beatInflation hotMonth sellOff boughtTheDip
steelNerves yearWithoutSale longDistance tenThousand hundredThousand million yearOfFreedom aboveDebts subscriptionEnded
weekWithoutSpending allSorted calmDecember halfSaved goalMet firstOverpayment mostExpensiveFirst betterTerms
bigOverpayment turningPoint debtFree christmasGift perfectZero fridayThirteenth anniversary`.split(/\s+/);

describe('the badges of before', () => {
  it('are 87, and each one joined a rule, became a moment or went, exactly once', () => {
    expect(BEFORE).toHaveLength(87);
    const placed = [...Object.keys(JOINED), ...MOMENT_IDS, ...GONE];
    expect(placed.toSorted()).toEqual(BEFORE.toSorted());
    expect(new Set(placed).size).toBe(placed.length);
  });

  it('join the rules of the badge draft', () => {
    expect(Object.keys(JOINED)).toEqual([
      'cushion',
      'retirement',
      'ikeAccount',
      'ikzeAccount',
      'okiAccount',
      'severalBaskets',
      'noDominance',
      'longDistance',
    ]);
    expect(new Set(Object.values(JOINED)).size).toBe(4);
    expect(MOMENT_IDS).toHaveLength(36);
  });

  it('share no id with a rule', () => {
    expect(RULE_IDS.filter((id) => (BEFORE as string[]).includes(id))).toEqual([]);
  });
});
