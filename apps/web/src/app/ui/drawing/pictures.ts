import { badge } from './badge';
import type { BadgeArtName } from './badges';
import { crest } from './crest';
import type { Drawing } from './ink';
import type { RuleArtName } from './rules';
import { pillars, scene } from './scene';
import type { SceneName } from './scenes';
import { streak, type StreakArt } from './streaks';

/** What `ui-picture` can draw. */
export type PictureOf =
  | { kind: 'badge'; name: BadgeArtName; level?: number; small?: boolean }
  | { kind: 'rule'; name: RuleArtName }
  | { kind: 'crest'; level: number; small?: boolean }
  | { kind: 'streak'; name: StreakArt; months: number; missed?: readonly number[] }
  | { kind: 'scene'; name: SceneName; white?: boolean }
  | { kind: 'pillars'; white?: boolean };

const WHITE = ['#ffffff', '#ffffff'];

export function draw(p: PictureOf): Drawing {
  switch (p.kind) {
    case 'badge':
      return badge(p.name, p.level, p.small);
    case 'rule':
      return badge(p.name);
    case 'crest':
      return crest(p.level, p.small);
    case 'streak':
      return streak(p.name, p.months, p.missed);
    case 'scene':
      return scene(p.name, p.white ? WHITE : undefined);
    case 'pillars':
      return pillars(p.white ? WHITE : undefined);
  }
}
export { paint } from './ink';
