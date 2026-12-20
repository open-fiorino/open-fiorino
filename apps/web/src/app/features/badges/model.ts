import { tr } from '../../core/i18n';
import type { BadgeArtName } from '../../ui/drawing/badges';
import type { StreakArt } from '../../ui/drawing/streaks';

/** A drawn badge the server can give; there is no account that is a credit card yet. */
export type BadgeId = Exclude<BadgeArtName, 'cardUnderControl'>;

export interface Badge {
  id: BadgeId;
  section: string;
  home: boolean;
  private: boolean;
  points: number[];
  /** The day of each level, or null. */
  levels: (string | null)[];
  /** Earned by the home before this person lived there. */
  before: boolean;
}
export interface Streak {
  id: StreakArt;
  home: boolean;
  private: boolean;
  optional: boolean;
  on: boolean;
  from: string | null;
  count: number;
  missed: number[];
  done: number;
}
export interface BadgesOn {
  off: false;
  points: number;
  crest: { level: number; from: number; next: number | null };
  streaks: Streak[];
  badges: Badge[];
}
export type BadgesView = BadgesOn | { off: true };

export type Whose = '' | 'mine' | 'home';
export type Seen = '' | 'open' | 'private';

export const levelOf = (b: Pick<Badge, 'levels'>): number => b.levels.filter(Boolean).length;

/** The level to draw: the one reached, or the first one of a badge still to earn. */
export const drawnLevel = (b: Pick<Badge, 'levels'>): number => Math.max(1, levelOf(b));

export function filtered(all: Badge[], whose: string, seen: string): Badge[] {
  return all.filter(
    (b) => (!whose || (whose === 'home') === b.home) && (!seen || (seen === 'private') === b.private),
  );
}

export interface Shelf {
  home: boolean;
  sections: { id: string; badges: Badge[] }[];
  got: number;
  all: number;
}
/** Own badges and those of the home, each in sections in the order they came; earned ones first. */
export function shelves(badges: Badge[]): Shelf[] {
  return [false, true].flatMap((home) => {
    const mine = badges.filter((b) => b.home === home);
    if (!mine.length) return [];
    const sections = [...new Set(mine.map((b) => b.section))].map((id) => ({
      id,
      badges: mine.filter((b) => b.section === id).sort((a, b) => Number(!levelOf(a)) - Number(!levelOf(b))),
    }));
    return [{ home, sections, got: mine.filter((b) => levelOf(b)).length, all: mine.length }];
  });
}

/** What is reached of a badge with levels and what comes next, in its short names of levels. */
export function levelText(b: Pick<Badge, 'levels'>, names: string[]): string {
  const level = levelOf(b);
  const [now, next] = [names[level - 1], names[level]];
  if (!now) return tr('badges.firstLevel', { next: next ?? '' });
  return next ? tr('badges.nextLevel', { now, next }) : now;
}

/** Points of a badge: of one with levels those earned out of all. */
export function pointsText(b: Pick<Badge, 'levels' | 'points' | 'before'>): string {
  const sum = (points: number[]) => points.reduce((a, x) => a + x, 0);
  const all = sum(b.points);
  if (!all || b.before) return tr('badges.zeroPoints');
  if (b.points.length === 1) return tr('badges.pointsShort', { points: all });
  return tr('badges.pointsOfAll', { got: sum(b.points.slice(0, levelOf(b))), all });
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

/** How far the crest is on its way to the next level, 0 to 1. */
export const progress = ({ points, crest }: Pick<BadgesOn, 'points' | 'crest'>): number =>
  crest.next === null ? 1 : (points - crest.from) / (crest.next - crest.from);

/** The signs of a badge or a streak in words: of the home, and who alone sees it. */
export const signs = (b: { home: boolean; private: boolean }): string[] => [
  ...(b.home ? [tr('badges.signHome')] : []),
  ...(b.private ? [b.home ? tr('badges.signPrivateHome') : tr('badges.signPrivate')] : []),
];
