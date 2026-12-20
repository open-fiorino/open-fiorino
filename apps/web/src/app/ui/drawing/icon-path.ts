import { type IconName, ICONS } from './icons';
import { pathOf } from './ink';
import { random, shaken } from './pen';

const made = new Map<IconName, string>();

/** An icon as one SVG path on 24 x 24. */
export function iconPath(name: IconName): string {
  let path = made.get(name);
  if (!path) {
    const next = random(`${name}icon`);
    path = ICONS[name]()
      .map((l) => pathOf(shaken(l, 2.2, next), 0.12))
      .join('');
    made.set(name, path);
  }
  return path;
}
