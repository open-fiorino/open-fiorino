import type { Params } from '@angular/router';
import { at, groupOf, type NavItem, type Pillar } from './nav';

export interface Level {
  label: string;
  /** None on the first screen of a pillar: it is the one the name would lead to. */
  path: string | null;
  /** Set for a pillar: on a phone its name opens the list of its screens. */
  pillar?: Pillar;
}

const here = (url: string) => url.split(/[?#]/)[0] ?? '';

/** The menu entry the screen at `url` belongs to. */
function entryOf(url: string): NavItem | undefined {
  return (groupOf(url)?.items ?? [])
    .filter((i) => at(url, i.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

/** The levels above the screen at `url`: its pillar, then the menu entry when the screen lies deeper. */
export function levelsAbove(url: string): Level[] {
  const group = groupOf(url);
  const entry = entryOf(url);
  const first = group?.items[0]?.path;
  const levels: Level[] = [];
  if (group?.heading)
    levels.push({ label: group.heading, path: here(url) === first ? null : first!, pillar: group.pillar });
  if (entry && here(url) !== entry.path && !entry.views?.some((t) => t.path === here(url)))
    levels.push({ label: entry.label, path: entry.path });
  return levels;
}

/** The screen at `url`: its views, also those with a path of their own, are one screen. */
export function screenOf(url: string): string {
  const entry = entryOf(url);
  return entry?.views?.some((v) => v.path === here(url)) ? entry.path : here(url);
}

/** Picks kept while moving inside a section, such as the month or the accounts. */
export function keptFrom(url: string, query: Params): Params {
  const keep = entryOf(url)?.keep ?? [];
  return Object.fromEntries(keep.filter((k) => query[k]).map((k) => [k, query[k]]));
}
