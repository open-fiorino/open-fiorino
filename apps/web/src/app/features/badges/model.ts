import { tr } from '../../core/i18n';
import type { BadgeArtName } from '../../ui/drawing/badges';
import type { StreakArt } from '../../ui/drawing/streaks';
import { capital, day, money, percent, plural, span } from '../../ui';

/** A moment the server can give; each has its drawing. */
export type MomentId = BadgeArtName;
export type RuleId = 'safetyCushion' | 'regularity' | 'futureAccount' | 'spreadRisk' | 'patience';

/** How a rule stands now, as the server worked it out; fields as in `rules.ts` of the API. */
export type RuleNow =
  | { known: false }
  | {
      known: true;
      met: boolean;
      share: number;
      months?: number;
      missing?: number;
      quarters?: number;
      last?: string | null;
      kinds?: number;
      biggest?: number;
    };
export interface Rule {
  id: RuleId;
  /** The first day it was met; it counts for good. */
  met: string | null;
  now: RuleNow;
  /** Of those never met, the closest to being met. */
  closest: boolean;
}
export interface Moment {
  id: MomentId;
  level: number;
  on: string;
  home: boolean;
  private: boolean;
}
export interface Streak {
  id: StreakArt;
  home: boolean;
  private: boolean;
  from: string | null;
  count: number;
  missed: number[];
  done: number;
}
export interface CrestOn {
  off: false;
  /** Null, like `rules`, for a child and a home without investing. */
  level: number | null;
  rules: Rule[] | null;
  /** Newest first. */
  moments: Moment[];
  streaks: Streak[];
}
export type CrestView = CrestOn | { off: true };

export const RULES: Record<RuleId, { name: string; condition: string; why: string; phrase: string }> = {
  safetyCushion: {
    name: tr('badges.ruleCushion'),
    condition: tr('badges.ruleCushionIf'),
    why: tr('badges.ruleCushionWhy'),
    phrase: tr('badges.ruleCushionPhrase'),
  },
  regularity: {
    name: tr('badges.ruleRegular'),
    condition: tr('badges.ruleRegularIf'),
    why: tr('badges.ruleRegularWhy'),
    phrase: tr('badges.ruleRegularPhrase'),
  },
  futureAccount: {
    name: tr('badges.ruleFuture'),
    condition: tr('badges.ruleFutureIf'),
    why: tr('badges.ruleFutureWhy'),
    phrase: tr('badges.ruleFuturePhrase'),
  },
  spreadRisk: {
    name: tr('badges.ruleSpread'),
    condition: tr('badges.ruleSpreadIf'),
    why: tr('badges.ruleSpreadWhy'),
    phrase: tr('badges.ruleSpreadPhrase'),
  },
  patience: {
    name: tr('badges.rulePatience'),
    condition: tr('badges.rulePatienceIf'),
    why: tr('badges.rulePatienceWhy'),
    phrase: tr('badges.rulePatiencePhrase'),
  },
};

const UNKNOWN: Record<RuleId, string> = {
  safetyCushion: tr('badges.unknownCushion'),
  regularity: tr('badges.unknownPurchases'),
  futureAccount: tr('badges.unknownFuture'),
  spreadRisk: tr('badges.unknownSpread'),
  patience: tr('badges.unknownPurchases'),
};

/** The name of the level of the crest: by the number of rules met. */
export function crestName(level: number): string {
  const met = level - 1;
  if (met >= 5) return tr('badges.levelGood');
  if (met >= 3) return tr('badges.levelCareful');
  if (met >= 1) return tr('badges.levelBeginner');
  return tr('badges.levelStart');
}

/** One sentence of the rules met, in their order. */
export function sentence(rules: Pick<Rule, 'id' | 'met'>[]): string {
  const met = rules.filter((r) => r.met);
  if (!met.length) return tr('badges.sentenceNone');
  if (met.length === rules.length) return tr('badges.sentenceAll');
  const phrases = met.map((r) => RULES[r.id].phrase);
  const last = phrases.pop()!;
  const list = phrases.length ? `${phrases.join(', ')}${tr('common.and')}${last}` : last;
  return `${capital(list)}.`;
}

/** How the rule stands now, in words from the person's own data; for a rule not met, what is missing. */
export function stateText(r: Pick<Rule, 'id' | 'now'>): string {
  const now = r.now;
  if (!now.known) return UNKNOWN[r.id];
  switch (r.id) {
    case 'safetyCushion': {
      const months = plural(Math.floor(now.months ?? 0), 'badges.monthCount');
      return now.met
        ? tr('badges.stateCushion', { months })
        : tr('badges.stateCushionMissing', { months, missing: money(now.missing ?? 0, { digits: 0 }) });
    }
    case 'regularity': {
      const quarters = now.quarters ?? 0;
      return now.met
        ? tr('badges.stateRegular', { quarters: plural(quarters, 'badges.quarterCount') })
        : tr('badges.stateRegularMissing', { quarters });
    }
    case 'futureAccount':
      if (!now.last) return tr('badges.stateFutureNone');
      return now.met
        ? tr('badges.stateFuture', { day: day(now.last) })
        : tr('badges.stateFutureOld', { day: day(now.last) });
    case 'spreadRisk': {
      const kinds = now.kinds ?? 0;
      const biggest = percent(now.biggest ?? 0, { digits: 0 });
      if (!kinds) return tr('badges.stateNothingHeld');
      if (now.met) return tr('badges.stateSpread', { kinds: plural(kinds, 'badges.kindCount'), biggest });
      return kinds < 2
        ? tr('badges.stateSpreadKinds', { kinds: plural(kinds, 'badges.kindCount') })
        : tr('badges.stateSpreadBiggest', { biggest });
    }
    case 'patience':
      return now.months === undefined
        ? tr('badges.stateNothingHeld')
        : tr('badges.statePatience', { held: span(now.months) });
  }
}

/** The line under the name of a rule: how it stands, and whether it is the closest one or no longer met now. */
export function ruleLine(r: Rule): string {
  const text = stateText(r);
  const state = text.charAt(0).toLocaleLowerCase() + text.slice(1);
  if (!r.met) return r.closest ? tr('badges.closest', { state }) : text;
  return r.now.known && !r.now.met ? tr('badges.notNow', { state }) : text;
}

/** As many years of a streak are drawn at first. */
const RECENT = 3;
/**
 * The months of a streak to draw, twelve in one object: without the years that have none, and of the rest the last
 * three unless `all`. `more`: there are older ones.
 */
export function drawnMonths(s: Pick<Streak, 'count' | 'missed'>, all = false) {
  const gaps = new Set(s.missed);
  const years = Array.from({ length: Math.ceil(s.count / 12) }, (_, y) =>
    Array.from({ length: Math.min(12, s.count - y * 12) }, (_m, m) => !gaps.has(y * 12 + m)),
  ).filter((y) => y.includes(true));
  const months = (all ? years : years.slice(-RECENT)).flat();
  return {
    count: months.length,
    missed: months.flatMap((done, i) => (done ? [] : [i])),
    more: years.length > RECENT,
  };
}

/** The signs of a moment or a streak in words: of the home, and who alone sees it. */
export const signs = (b: { home: boolean; private: boolean }): string[] => [
  ...(b.home ? [tr('badges.signHome')] : []),
  ...(b.private ? [b.home ? tr('badges.signPrivateHome') : tr('badges.signPrivate')] : []),
];
