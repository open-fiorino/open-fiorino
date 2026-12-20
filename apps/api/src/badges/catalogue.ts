/**
 * Every badge, streak and level of the crest: what is easy to change is here and nowhere else. Texts are in
 * the web app under the same ids, drawings in `ui/drawing`. Conditions are in `rules-*.ts`, their thresholds here.
 */

export type Pillar = 'saving' | 'investing' | 'loans';
export interface Badge {
  /** Points of each level; most badges have one. Profit, amounts of money and frequent trading give none. */
  points: number[];
  section: Section;
  /** Belongs to the home, not to one person. */
  home?: true;
  /** Seen by its owner alone (of a home: by its members), never shown to others. */
  private?: true;
  /** Shown only once earned. */
  secret?: true;
  /** Shown while the pillar is on. */
  pillar?: Pillar;
  /** Shown from this day, e.g. when a kind of account starts to exist. */
  from?: string;
}
export const SECTIONS = [
  'levels',
  'start',
  'home',
  'habits',
  'saving',
  'future',
  'spread',
  'style',
  'results',
  'debts',
  'wealth',
  'secret',
] as const;
export type Section = (typeof SECTIONS)[number];

const LEVELS = [25, 50, 100];
const home = true as const;
const secret = true as const;
/** Short for `private: true`. */
const own = { private: true as const };
const invest = { pillar: 'investing' as const };
const debt = { pillar: 'loans' as const, home, ...own };
const save = { pillar: 'saving' as const, home };

const defined = {
  cushion: { points: LEVELS, section: 'levels', ...save, ...own },
  setAside: { points: [0, 0, 0], section: 'levels', ...save, ...own },
  withinPlan: { points: LEVELS, section: 'levels', ...save },
  investingYears: { points: LEVELS, section: 'levels', ...invest },
  paidIn: { points: LEVELS, section: 'levels', ...invest, ...own },
  retirement: { points: LEVELS, section: 'levels', ...invest, ...own },
  severalBaskets: { points: LEVELS, section: 'levels', ...invest },
  shorterLoan: { points: LEVELS, section: 'levels', ...debt },
  paidOffLoan: { points: LEVELS, section: 'levels', ...debt },
  savedInterest: { points: LEVELS, section: 'levels', ...debt },

  firstStep: { points: [10], section: 'start' },
  complete: { points: [25], section: 'start', home },
  brokerAccount: { points: [25], section: 'start', ...invest, ...own },
  firstPurchase: { points: [25], section: 'start', ...invest },
  firstDividend: { points: [10], section: 'start', ...invest, ...own },
  firstBond: { points: [10], section: 'start', ...invest, ...own },
  firstEtf: { points: [10], section: 'start', ...invest, ...own },

  betterTogether: { points: [10], section: 'home', home },
  fullHouse: { points: [10], section: 'home', home, ...own },
  goodAdvice: { points: [25], section: 'home' },
  sharedAccount: { points: [10], section: 'home', home, ...own },
  sharedGoal: { points: [25], section: 'home', ...save },
  everyoneOwn: { points: [10], section: 'home', home },
  childsJar: { points: [10], section: 'home', pillar: 'saving', ...own },
  familyMeeting: { points: [10], section: 'home', home },
  team: { points: [25], section: 'home', home },

  ikeAccount: { points: [25], section: 'future', ...invest, ...own },
  ikzeAccount: { points: [25], section: 'future', ...invest, ...own },
  okiAccount: { points: [25], section: 'future', ...invest, ...own, from: '2027-01-01' },
  ppkAccount: { points: [25], section: 'future', ...invest, ...own },
  futureSet: { points: [50], section: 'future', ...invest, ...own, from: '2027-01-01' },
  sharedFuture: { points: [50], section: 'future', ...invest, home, ...own },
  fullIke: { points: [100], section: 'future', ...invest, ...own },
  fullIkze: { points: [100], section: 'future', ...invest, ...own },
  threeYears: { points: [100], section: 'future', ...invest, ...own },

  twoBrokers: { points: [25], section: 'spread', ...invest, ...own },
  preciousMetal: { points: [25], section: 'spread', ...invest, ...own },
  threeRegions: { points: [25], section: 'spread', ...invest },
  threeCurrencies: { points: [25], section: 'spread', ...invest },
  calmPart: { points: [25], section: 'spread', ...invest },
  withinGuarantee: { points: [25], section: 'spread', pillar: 'saving', ...own },
  collector: { points: [25], section: 'spread', ...invest },
  fourParts: { points: [50], section: 'spread', ...invest, ...own },
  noDominance: { points: [50], section: 'spread', ...invest },
  balance: { points: [50], section: 'spread', ...invest },

  monthPlan: { points: [10], section: 'habits', ...save },
  goalWithDate: { points: [10], section: 'habits', pillar: 'saving' },
  yearReview: { points: [10], section: 'habits' },
  backup: { points: [10], section: 'habits', home },
  safeSignIn: { points: [10], section: 'habits', ...own },
  saveFirst: { points: [25], section: 'habits', pillar: 'saving' },
  freshData: { points: [50], section: 'habits', ...save },
  planKept: { points: [50], section: 'habits', ...save },

  rocketMonth: { points: [0], section: 'results', ...invest, ...own },
  greenYear: { points: [0], section: 'results', ...invest, ...own },
  greenStreak: { points: [0], section: 'results', ...invest, ...own },
  doubled: { points: [0], section: 'results', ...invest, ...own },
  tenTimes: { points: [0], section: 'results', ...invest, ...own },
  backFromBottom: { points: [0], section: 'results', ...invest, ...own },
  newPeak: { points: [0], section: 'results', ...invest, ...own },
  beatInflation: { points: [0], section: 'results', ...invest, ...own },

  hotMonth: { points: [0], section: 'style', ...invest, ...own },
  sellOff: { points: [0], section: 'style', ...invest, ...own },
  boughtTheDip: { points: [0], section: 'style', ...invest, ...own },
  steelNerves: { points: [50], section: 'style', ...invest },
  yearWithoutSale: { points: [100], section: 'style', ...invest },
  longDistance: { points: [250], section: 'style', ...invest },

  tenThousand: { points: [0], section: 'wealth', home, ...own },
  hundredThousand: { points: [0], section: 'wealth', home, ...own },
  million: { points: [0], section: 'wealth', home, ...own },
  yearOfFreedom: { points: [0], section: 'wealth', home, ...own },
  aboveDebts: { points: [0], section: 'wealth', ...debt },

  subscriptionEnded: { points: [10], section: 'saving', ...save },
  weekWithoutSpending: { points: [25], section: 'saving', ...save },
  allSorted: { points: [25], section: 'saving', ...save },
  calmDecember: { points: [25], section: 'saving', ...save },
  halfSaved: { points: [50], section: 'saving', ...save, ...own },
  goalMet: { points: [50], section: 'saving', ...save },

  firstOverpayment: { points: [25], section: 'debts', ...debt },
  mostExpensiveFirst: { points: [25], section: 'debts', ...debt },
  betterTerms: { points: [50], section: 'debts', ...debt },
  bigOverpayment: { points: [100], section: 'debts', ...debt },
  turningPoint: { points: [100], section: 'debts', ...debt },
  debtFree: { points: [250], section: 'debts', ...debt },

  christmasGift: { points: [10], section: 'secret', secret },
  perfectZero: { points: [10], section: 'secret', secret, ...own },
  fridayThirteenth: { points: [0], section: 'secret', secret, ...invest },
  anniversary: { points: [25], section: 'secret', secret },
} satisfies Record<string, Badge>;

export type BadgeId = keyof typeof defined;
export const BADGES: Record<BadgeId, Badge> = defined;
export const BADGE_IDS = Object.keys(defined) as BadgeId[];

/**
 * Not in the catalogue yet: a credit card paid in full for six months ("Karta pod kontrolą"), as the app does not
 * know which account is a credit card.
 */

export interface Streak {
  home?: true;
  private?: true;
  pillar?: Pillar;
  /** Off until the person switches it on. */
  optional?: true;
}
const streaks = {
  city: { pillar: 'saving' },
  orchard: { pillar: 'investing' },
  bridge: { pillar: 'loans', home, private: true },
  lights: { pillar: 'saving', home },
  shelf: { pillar: 'saving', home, optional: true },
  sun: { pillar: 'investing', optional: true },
  balloons: { pillar: 'loans', home, private: true, optional: true },
  stars: { home, optional: true },
} satisfies Record<string, Streak>;
export type StreakId = keyof typeof streaks;
export const STREAKS: Record<StreakId, Streak> = streaks;
export const STREAK_IDS = Object.keys(streaks) as StreakId[];
export const POINTS_A_MONTH = 5;

/** Points at which each level of the crest starts. */
export const CREST = [0, 100, 300, 700, 1300, 2200];

/** Badges a child can get: simple ones for a jar of their own. */
export const FOR_CHILDREN: readonly BadgeId[] = ['childsJar'];

/** Thresholds of the conditions, in the order of levels where there is more than one. */
export const LIMITS = {
  cushionMonths: [1, 3, 6],
  setAside: [1_000, 10_000, 50_000],
  monthsWithinPlan: [3, 12, 36],
  yearsInvesting: [1, 5, 10],
  /** Own money paid in, in months of spending. */
  paidInMonths: [6, 24, 60],
  retirementShare: [0, 0.5, 1],
  yearsShorter: [1, 3, 10],
  loanPaid: [0.25, 0.5, 1],
  savedInterest: [1_000, 10_000, 50_000],
  /** Fewest full months to tell usual spending from. */
  monthsToKnowSpending: 3,
  people: 4,
  calmShare: 0.2,
  /** Guaranteed by the fund in each bank, in euro. */
  guaranteeEur: 100_000,
  assets: 20,
  oneCompany: 0.1,
  monthsWithoutDominance: 3,
  /** Points of percent off the plan that count as off, and as back. */
  offPlan: 5,
  backOnPlan: 2,
  daysToSaveFirst: 3,
  freshMonths: 6,
  planMonths: 3,
  rocket: 0.3,
  greenMonths: 6,
  drop: 0.2,
  peakWaitDays: 365,
  tradesInMonth: 100,
  soldShare: 0.8,
  calmDays: 30,
  yearsHeld: 5,
  wealth: { tenThousand: 10_000, hundredThousand: 100_000, million: 1_000_000 },
  quietDays: 7,
  halfSaved: 0.5,
  overpaidInstallments: 10,
} as const;
