import type { CategoryKey } from '../bank/engine.js';

/**
 * Colours of envelopes, by their place on the list: "Stałe opłaty" first, then the starting envelopes in their order.
 * Neighbours stay apart for colour-blind people. No red and no green, as those tell a state. The web app has the same
 * eight as `--env-0` … `--env-7`.
 */
export const COLORS = 8;
export const FIXED_COLOR = 0;

export interface Starting {
  key: CategoryKey;
  color: number;
  icon: EnvelopeIcon;
}

/** The envelopes a home may start with. Fixed payments are not here: their amount counts itself. */
export const STARTING_ENVELOPES: Starting[] = [
  { key: 'food', color: 1, icon: 'shopping' },
  { key: 'eatingOut', color: 2, icon: 'food' },
  { key: 'transport', color: 3, icon: 'transport' },
  { key: 'shopping', color: 4, icon: 'clothes' },
  { key: 'health', color: 5, icon: 'health' },
  { key: 'fun', color: 6, icon: 'fun' },
  { key: 'children', color: 7, icon: 'children' },
];

/** Icons to choose from, names of drawings in the web app. */
export const ICONS = [
  'envelope',
  'shopping',
  'food',
  'transport',
  'clothes',
  'health',
  'fun',
  'children',
  'home',
  'gift',
  'travel',
  'education',
  'pets',
  'sport',
  'phone',
  'energy',
  'insurance',
  'other',
] as const;

/** What an envelope may show: an icon to choose, or the one of fixed payments. */
export type EnvelopeIcon = (typeof ICONS)[number] | 'payments';

/** The colour for a new envelope: a free one, else the one used least, the first of equals. */
export function freeColor(used: number[]): number {
  const count = Array.from<unknown, number>({ length: COLORS }, (_, c) => (c === FIXED_COLOR ? 1 : 0));
  for (const c of used) count[c]!++;
  return count.indexOf(Math.min(...count));
}
