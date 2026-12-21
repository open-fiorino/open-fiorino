import type { Badge, BadgeId } from './model';

export interface ShownBadge {
  id: BadgeId;
  level: number;
  home: boolean;
}
/** All that people outside get to know, in an invitation to a home. */
export interface PublicProfile {
  name: string;
  crest?: { level: number };
  badges?: { count: number; top: ShownBadge[] };
}
export type Group = 'crest' | 'badges' | 'homeBadges';

export interface ProfileSettings extends Record<Group, boolean> {
  nickname: string;
  top: BadgeId[];
  /** Already asked, with the first invitation, what it shows. */
  asked: boolean;
  /** The person switched badges off altogether. */
  off: boolean;
  /** What there is to show. */
  has: ShownBadge[];
  /** Exactly what others get now. */
  shown: PublicProfile;
}

export const MAX_TOP = 6;
/** An invitation shows as many of them. */
export const IN_INVITATION = 3;

/** For drawing with the signs of a badge; those shown to others are never private. */
export const signed = (b: ShownBadge): Pick<Badge, 'id' | 'home' | 'private' | 'levels'> => ({
  id: b.id,
  home: b.home,
  private: false,
  levels: Array<string>(b.level).fill('shown'),
});

/** The badges to pick from that are switched on, in the order of the catalogue. */
export const pickable = (s: ProfileSettings): ShownBadge[] =>
  s.has.filter((b) => (b.home ? s.homeBadges : s.badges));

/** Adds the badge at the end or takes it away; null when there is no more room. */
export function toggled(top: BadgeId[], id: BadgeId): BadgeId[] | null {
  if (top.includes(id)) return top.filter((x) => x !== id);
  return top.length < MAX_TOP ? [...top, id] : null;
}
