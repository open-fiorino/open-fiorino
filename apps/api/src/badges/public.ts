import { type BadgeId, BADGES, type StreakId } from './catalogue.js';

/** At most as many badges are shown by name; an invitation shows the first three. */
export const MAX_TOP = 6;
/** Picked for a person who switches badges on and has not picked any. */
const FIRST_TOP = 3;

export interface ShownBadge {
  id: BadgeId;
  level: number;
  home: boolean;
}
export interface ShownStreak {
  id: StreakId;
  months: number;
  home: boolean;
}
/** Everything a person could show: only open badges and streaks, of the pillars they use, earned by them. */
export interface Shareable {
  level: number;
  badges: ShownBadge[];
  streaks: ShownStreak[];
}
export interface Choice {
  crest: boolean;
  badges: boolean;
  homeBadges: boolean;
  streaks: boolean;
  top: string[];
}

/**
 * All that ever leaves the server about a person for people outside their home. It is built field by field from
 * this list, never by removing fields from something larger: no points, sums, institutions, names of others or word
 * of a private badge.
 */
export interface PublicProfile {
  name: string;
  crest?: { level: number };
  badges?: { count: number; top: ShownBadge[] };
  streaks?: ShownStreak[];
}

const groups = (all: ShownBadge[], c: Pick<Choice, 'badges' | 'homeBadges'>) =>
  all.filter((b) => (b.home ? c.homeBadges : c.badges));

/** `all` is null for a person who switched badges off: then only the name is shown. */
export function publicProfile(name: string, choice: Choice, all: Shareable | null): PublicProfile {
  const shown: PublicProfile = { name };
  if (!all) return shown;
  if (choice.crest) shown.crest = { level: all.level };
  const badges = groups(all.badges, choice);
  if (badges.length) {
    const top = choice.top.flatMap((id) => badges.find((b) => b.id === id) ?? []).slice(0, MAX_TOP);
    shown.badges = {
      count: badges.length,
      top: top.map(({ id, level, home }) => ({ id, level, home })),
    };
  }
  const streaks = choice.streaks ? all.streaks.filter((s) => s.months && (!s.home || choice.homeBadges)) : [];
  if (streaks.length) shown.streaks = streaks.map(({ id, months, home }) => ({ id, months, home }));
  return shown;
}

/** The hardest badges first; for whoever has not picked any. */
export function firstTop(all: ShownBadge[], choice: Pick<Choice, 'badges' | 'homeBadges'>): BadgeId[] {
  const worth = (b: ShownBadge) => BADGES[b.id].points[b.level - 1] ?? 0;
  return groups(all, choice)
    .sort((a, b) => worth(b) - worth(a))
    .slice(0, FIRST_TOP)
    .map((b) => b.id);
}
