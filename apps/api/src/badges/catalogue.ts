/**
 * The five rules of the crest, the moments and the streaks: what is easy to change is here and nowhere else. Texts
 * are in the web app under the same ids, drawings of moments in `ui/drawing`. Conditions are in `rules.ts` and
 * `moments-*.ts`, their thresholds here.
 */

export type Pillar = 'saving' | 'investing' | 'loans';

/** The five rules of a good investor; each one met, ever, adds a piece of the crest. */
export const RULE_IDS = ['safetyCushion', 'regularity', 'futureAccount', 'spreadRisk', 'patience'] as const;
export type RuleId = (typeof RULE_IDS)[number];
/** Rules of the home as a whole, not of one person. */
export const HOME_RULES: readonly RuleId[] = ['safetyCushion'];

export interface Moment {
  /** How many levels it has; most have one. */
  levels?: number;
  /** Belongs to the home, not to one person. */
  home?: true;
  /** Seen by its owner alone (of a home: by its members), never shown to others. */
  private?: true;
  /** Shown while the pillar is on. */
  pillar?: Pillar;
}

const home = true as const;
/** Short for `private: true`. */
const own = { private: true as const };
const invest = { pillar: 'investing' as const };
const debt = { pillar: 'loans' as const, home, ...own };
const save = { pillar: 'saving' as const, home };
const three = { levels: 3 };

/** What happened once and is worth remembering; shown only after it happened. */
const moments = {
  firstPurchase: { ...invest },
  firstDividend: { ...invest, ...own },
  firstBond: { ...invest, ...own },
  firstEtf: { ...invest, ...own },
  investingYears: { ...three, ...invest },
  fullIke: { ...invest, ...own },
  fullIkze: { ...invest, ...own },
  steelNerves: { ...invest },
  greenYear: { ...invest, ...own },
  beatInflation: { ...invest, ...own },
  backFromBottom: { ...invest, ...own },
  doubled: { ...invest, ...own },
  tenTimes: { ...invest, ...own },

  tenThousand: { home, ...own },
  hundredThousand: { home, ...own },
  million: { home, ...own },
  yearOfFreedom: { home, ...own },
  aboveDebts: { ...debt },
  goalMet: { ...save },
  sharedGoal: { ...save },
  childsJar: { pillar: 'saving', ...own },
  planKept: { ...save },
  withinPlan: { ...three, ...save },
  calmDecember: { ...save },
  halfSaved: { ...save, ...own },

  firstOverpayment: { ...debt },
  bigOverpayment: { ...debt },
  betterTerms: { ...debt },
  shorterLoan: { ...three, ...debt },
  savedInterest: { ...three, ...debt },
  turningPoint: { ...debt },
  paidOffLoan: { ...three, ...debt },
  debtFree: { ...debt },
  betterTogether: { home },
  anniversary: {},
  christmasGift: {},
} satisfies Record<string, Moment>;

export type MomentId = keyof typeof moments;
export const MOMENTS: Record<MomentId, Moment> = moments;
export const MOMENT_IDS = Object.keys(moments) as MomentId[];
export const levelsOf = (id: MomentId) => MOMENTS[id].levels ?? 1;

/** Moments a child can have: simple ones for a jar of their own. */
export const FOR_CHILDREN: readonly MomentId[] = ['childsJar'];

/**
 * Badges of before that joined a rule; their awards stay in `badge_awards`. Those that prove the rule were turned
 * into it once, by the migration `crest_of_rules`.
 */
export const JOINED: Readonly<Record<string, RuleId>> = {
  cushion: 'safetyCushion',
  retirement: 'futureAccount',
  ikeAccount: 'futureAccount',
  ikzeAccount: 'futureAccount',
  okiAccount: 'futureAccount',
  severalBaskets: 'spreadRisk',
  noDominance: 'spreadRisk',
  longDistance: 'patience',
};
/** Badges of before that are gone; their awards stay in `badge_awards`, so each can be brought back. */
export const GONE: readonly string[] = [
  'setAside',
  'paidIn',
  'firstStep',
  'complete',
  'brokerAccount',
  'fullHouse',
  'sharedAccount',
  'everyoneOwn',
  'familyMeeting',
  'team',
  'ppkAccount',
  'futureSet',
  'sharedFuture',
  'threeYears',
  'twoBrokers',
  'preciousMetal',
  'threeRegions',
  'threeCurrencies',
  'calmPart',
  'withinGuarantee',
  'collector',
  'fourParts',
  'balance',
  'monthPlan',
  'goalWithDate',
  'yearReview',
  'backup',
  'safeSignIn',
  'saveFirst',
  'freshData',
  'rocketMonth',
  'greenStreak',
  'newPeak',
  'hotMonth',
  'sellOff',
  'boughtTheDip',
  'yearWithoutSale',
  'mostExpensiveFirst',
  'subscriptionEnded',
  'weekWithoutSpending',
  'allSorted',
  'perfectZero',
  'fridayThirteenth',
];

export interface Streak {
  home?: true;
  private?: true;
  pillar: Pillar;
}
const streaks = {
  city: { pillar: 'saving' },
  orchard: { pillar: 'investing' },
  bridge: { pillar: 'loans', home, private: true },
} satisfies Record<string, Streak>;
export type StreakId = keyof typeof streaks;
export const STREAKS: Record<StreakId, Streak> = streaks;
export const STREAK_IDS = Object.keys(streaks) as StreakId[];

/** Thresholds of the conditions, in the order of levels where there is more than one. */
export const LIMITS = {
  /** Money in the bank, in usual months of spending. */
  cushionMonths: 3,
  /** Quarters in a row, each with a purchase. */
  quarters: 4,
  /** Months back in which a payment to an IKE or IKZE still counts as made now. */
  paidWithinMonths: 12,
  kinds: 2,
  oneCompany: 0.1,
  yearsHeld: 3,

  monthsWithinPlan: [3, 12, 36],
  yearsInvesting: [1, 5, 10],
  yearsShorter: [1, 3, 10],
  loanPaid: [0.25, 0.5, 1],
  savedInterest: [1_000, 10_000, 50_000],
  /** Fewest full months to tell usual spending from. */
  monthsToKnowSpending: 3,
  drop: 0.2,
  calmDays: 30,
  wealth: { tenThousand: 10_000, hundredThousand: 100_000, million: 1_000_000 },
  halfSaved: 0.5,
  overpaidInstallments: 10,
  planMonths: 3,
} as const;
