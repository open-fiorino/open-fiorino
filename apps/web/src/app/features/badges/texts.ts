import { tr } from '../../core/i18n';
import type { StreakArt } from '../../ui/drawing/streaks';
import type { MomentId } from './model';

/** Names of moments and what each was; ids, drawings and texts share their names. `levels`: short names of levels. */
export interface MomentText {
  name: string;
  how: string;
  levels?: string[];
}
export const MOMENT_TEXTS: Record<MomentId, MomentText> = {
  firstPurchase: { name: tr('badges.firstPurchase'), how: tr('badges.firstPurchaseHow') },
  firstDividend: { name: tr('badges.firstDividend'), how: tr('badges.firstDividendHow') },
  firstBond: { name: tr('badges.firstBond'), how: tr('badges.firstBondHow') },
  firstEtf: { name: tr('badges.firstEtf'), how: tr('badges.firstEtfHow') },
  investingYears: {
    name: tr('badges.investingYears'),
    how: tr('badges.investingYearsHow'),
    levels: [tr('badges.investingYears1'), tr('badges.investingYears2'), tr('badges.investingYears3')],
  },
  fullIke: { name: tr('badges.fullIke'), how: tr('badges.fullIkeHow') },
  fullIkze: { name: tr('badges.fullIkze'), how: tr('badges.fullIkzeHow') },
  steelNerves: { name: tr('badges.steelNerves'), how: tr('badges.steelNervesHow') },
  greenYear: { name: tr('badges.greenYear'), how: tr('badges.greenYearHow') },
  beatInflation: { name: tr('badges.beatInflation'), how: tr('badges.beatInflationHow') },
  backFromBottom: { name: tr('badges.backFromBottom'), how: tr('badges.backFromBottomHow') },
  doubled: { name: tr('badges.doubled'), how: tr('badges.doubledHow') },
  tenTimes: { name: tr('badges.tenTimes'), how: tr('badges.tenTimesHow') },
  tenThousand: { name: tr('badges.tenThousand'), how: tr('badges.tenThousandHow') },
  hundredThousand: { name: tr('badges.hundredThousand'), how: tr('badges.hundredThousandHow') },
  million: { name: tr('badges.million'), how: tr('badges.millionHow') },
  yearOfFreedom: { name: tr('badges.yearOfFreedom'), how: tr('badges.yearOfFreedomHow') },
  aboveDebts: { name: tr('badges.aboveDebts'), how: tr('badges.aboveDebtsHow') },
  goalMet: { name: tr('badges.goalMet'), how: tr('badges.goalMetHow') },
  sharedGoal: { name: tr('badges.sharedGoal'), how: tr('badges.sharedGoalHow') },
  childsJar: { name: tr('badges.childsJar'), how: tr('badges.childsJarHow') },
  planKept: { name: tr('badges.planKept'), how: tr('badges.planKeptHow') },
  withinPlan: {
    name: tr('badges.withinPlan'),
    how: tr('badges.withinPlanHow'),
    levels: [tr('badges.withinPlan1'), tr('badges.withinPlan2'), tr('badges.withinPlan3')],
  },
  calmDecember: { name: tr('badges.calmDecember'), how: tr('badges.calmDecemberHow') },
  halfSaved: { name: tr('badges.halfSaved'), how: tr('badges.halfSavedHow') },
  firstOverpayment: { name: tr('badges.firstOverpayment'), how: tr('badges.firstOverpaymentHow') },
  bigOverpayment: { name: tr('badges.bigOverpayment'), how: tr('badges.bigOverpaymentHow') },
  betterTerms: { name: tr('badges.betterTerms'), how: tr('badges.betterTermsHow') },
  shorterLoan: {
    name: tr('badges.shorterLoan'),
    how: tr('badges.shorterLoanHow'),
    levels: [tr('badges.shorterLoan1'), tr('badges.shorterLoan2'), tr('badges.shorterLoan3')],
  },
  savedInterest: {
    name: tr('badges.savedInterest'),
    how: tr('badges.savedInterestHow'),
    levels: [tr('badges.savedInterest1'), tr('badges.savedInterest2'), tr('badges.savedInterest3')],
  },
  turningPoint: { name: tr('badges.turningPoint'), how: tr('badges.turningPointHow') },
  paidOffLoan: {
    name: tr('badges.paidOffLoan'),
    how: tr('badges.paidOffLoanHow'),
    levels: [tr('badges.paidOffLoan1'), tr('badges.paidOffLoan2'), tr('badges.paidOffLoan3')],
  },
  debtFree: { name: tr('badges.debtFree'), how: tr('badges.debtFreeHow') },
  betterTogether: { name: tr('badges.betterTogether'), how: tr('badges.betterTogetherHow') },
  anniversary: { name: tr('badges.anniversary'), how: tr('badges.anniversaryHow') },
  christmasGift: { name: tr('badges.christmasGift'), how: tr('badges.christmasGiftHow') },
};

/** `of`: what the months of a streak were like, e.g. "12 months with a purchase". */
export const STREAK_TEXTS: Record<StreakArt, { name: string; of: string }> = {
  city: { name: tr('badges.streakCity'), of: tr('badges.streakCityMonths') },
  orchard: { name: tr('badges.streakOrchard'), of: tr('badges.streakOrchardMonths') },
  bridge: { name: tr('badges.streakBridge'), of: tr('badges.streakBridgeMonths') },
};

/** The name of a moment, with the level reached when it has levels: `Staż inwestora: 5 lat`. */
export function momentName(m: { id: MomentId; level: number }): string {
  const text = MOMENT_TEXTS[m.id];
  const level = text.levels?.[m.level - 1];
  return level ? tr('badges.withLevel', { name: text.name, level }) : text.name;
}
