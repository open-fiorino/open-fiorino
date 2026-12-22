import { MOMENT_IDS, type MomentId } from './catalogue.js';

/** At most as many moments are shown by name; an invitation shows the first three. */
export const MAX_TOP = 6;
/** Picked for a person who switches moments on and has not picked any. */
const FIRST_TOP = 3;

export interface ShownBadge {
  id: MomentId;
  level: number;
  home: boolean;
}
/** Everything a person could show: the level of the crest, null without one, and open moments of theirs. */
export interface Shareable {
  level: number | null;
  badges: ShownBadge[];
}
export interface Choice {
  crest: boolean;
  badges: boolean;
  homeBadges: boolean;
  top: string[];
}

/**
 * All that ever leaves the server about a person for people they invite to a home. It is built field by field from
 * this list, never by removing fields from something larger: no rules, sums, institutions, names of others or word
 * of a private moment.
 */
export interface PublicProfile {
  name: string;
  crest?: { level: number };
  badges?: { count: number; top: ShownBadge[] };
}

const groups = (all: ShownBadge[], c: Pick<Choice, 'badges' | 'homeBadges'>) =>
  all.filter((b) => (b.home ? c.homeBadges : c.badges));

/** `all` is null for a person who switched badges off: then only the name is shown. */
export function publicProfile(name: string, choice: Choice, all: Shareable | null): PublicProfile {
  const shown: PublicProfile = { name };
  if (!all) return shown;
  if (choice.crest && all.level !== null) shown.crest = { level: all.level };
  const badges = groups(all.badges, choice);
  if (badges.length) {
    // A pick of a badge that went finds nothing and is left out.
    const top = choice.top.flatMap((id) => badges.find((b) => b.id === id) ?? []).slice(0, MAX_TOP);
    shown.badges = {
      count: badges.length,
      top: top.map(({ id, level, home }) => ({ id, level, home })),
    };
  }
  return shown;
}

/** Moments with the highest level first, then in the order of the catalogue; for whoever has not picked any. */
export function firstTop(all: ShownBadge[], choice: Pick<Choice, 'badges' | 'homeBadges'>): MomentId[] {
  return groups(all, choice)
    .toSorted((a, b) => b.level - a.level || MOMENT_IDS.indexOf(a.id) - MOMENT_IDS.indexOf(b.id))
    .slice(0, FIRST_TOP)
    .map((b) => b.id);
}
