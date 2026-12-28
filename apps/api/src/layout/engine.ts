export const PILLARS = ['saving', 'investing', 'loans'] as const;
export const ADDONS = ['reports', 'tax', 'business'] as const;
export const FEATURES = [...PILLARS, ...ADDONS] as const;
export type FeatureId = (typeof FEATURES)[number];

/** What a person chose for one feature, and how much data it had then. */
export interface Choice {
  on: boolean;
  seen: number;
}
export type Choices = Partial<Record<FeatureId, Choice>>;
export type Counts = Record<FeatureId, number>;

export interface FeatureState {
  on: boolean;
  /** Switched off, but data came in since: ask whether to switch it back on. */
  propose: boolean;
}

/**
 * What a person sees. A choice wins. Without one an add-on is on when it has data, and so is a pillar of an
 * account from before pillars (`fromData`); a new account that skipped the start shows all three pillars.
 */
export function resolve(choices: Choices, counts: Counts, fromData = false): Record<FeatureId, FeatureState> {
  const out = {} as Record<FeatureId, FeatureState>;
  for (const id of FEATURES) {
    const c = choices[id];
    const pillar = (PILLARS as readonly string[]).includes(id);
    const on = c ? c.on : pillar && !fromData ? true : counts[id] > 0;
    out[id] = { on, propose: !!c && !c.on && counts[id] > c.seen };
  }
  if (!PILLARS.some((id) => out[id].on)) {
    const open = PILLARS.filter((id) => choices[id]?.on !== false);
    for (const id of open.length ? open : PILLARS) out[id].on = true;
  }
  return out;
}

/** The stored choices without ids of features the app no longer has, so they are not saved again. */
const current = (choices: Choices): Choices =>
  Object.fromEntries(FEATURES.flatMap((id) => (choices[id] ? [[id, choices[id]]] : [])));

/** Applies switches to the stored choices; `null` when no pillar would stay on. */
export function choose(
  choices: Choices,
  counts: Counts,
  patch: Partial<Record<FeatureId, boolean>>,
  fromData = false,
): Choices | null {
  const next = current(choices);
  for (const id of FEATURES) {
    const on = patch[id];
    if (on !== undefined) next[id] = { on, seen: counts[id] };
  }
  const state = resolve(next, counts, fromData);
  return PILLARS.some((id) => next[id]?.on !== false && state[id].on) ? next : null;
}

/** "Not now" on a proposal: the data so far no longer asks. */
export function later(choices: Choices, counts: Counts, id: FeatureId): Choices {
  const c = choices[id];
  return c && !c.on ? { ...current(choices), [id]: { on: false, seen: counts[id] } } : choices;
}
