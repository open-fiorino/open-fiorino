import type { StreakArt } from '../../ui/drawing/streaks';
import type { Badge, BadgeId } from './model';

export interface ShownBadge {
  id: BadgeId;
  level: number;
  home: boolean;
}
/** All that people outside get to know, on the page of a profile and in an invitation. */
export interface PublicProfile {
  name: string;
  crest?: { level: number };
  badges?: { count: number; top: ShownBadge[] };
  streaks?: { id: StreakArt; months: number; home: boolean }[];
}
export type Group = 'crest' | 'badges' | 'homeBadges' | 'streaks';

export interface ProfileSettings extends Record<Group, boolean> {
  nickname: string;
  top: BadgeId[];
  /** Already asked, with the first invitation, what it shows. */
  asked: boolean;
  /** The person switched badges off altogether. */
  off: boolean;
  /** What there is to show. */
  has: { badges: ShownBadge[]; streaks: boolean };
  link: { link: string; until: string } | null;
  /** May invite to the app; to a home its administrator does. */
  invites: boolean;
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
  s.has.badges.filter((b) => (b.home ? s.homeBadges : s.badges));

/** Adds the badge at the end or takes it away; null when there is no more room. */
export function toggled(top: BadgeId[], id: BadgeId): BadgeId[] | null {
  if (top.includes(id)) return top.filter((x) => x !== id);
  return top.length < MAX_TOP ? [...top, id] : null;
}

export const profileLink = (origin: string, link: string) => `${origin}/p/${link}`;
export const appInviteLink = (origin: string, token: string) => `${origin}/join/${token}`;
