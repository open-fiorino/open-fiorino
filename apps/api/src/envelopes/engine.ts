/** Envelopes, payments and jars of a home, month by month. Pure and in whole grosze: no database, no clock. */

/** Amounts set for some months; a month without its own has those of the latest one before. */
export function amountAt(rows: { month: string; amount: number }[], month: string): number {
  let best: { month: string; amount: number } | undefined;
  for (const r of rows) if (r.month <= month && (!best || r.month > best.month)) best = r;
  return best?.amount ?? 0;
}

export interface MonthInput {
  month: string;
  /** Its last day has passed, so what is left goes on. */
  ended: boolean;
  income: number;
  /** By envelope: the amount of the month with money moved to and from it, and what was spent. */
  envelopes: Map<number, { given: number; spent: number }>;
  /** Payments due in the month, with the real amounts known so far, and the ones paid. */
  fixed: { given: number; spent: number };
  /** Amounts and deposits of all jars, less what was taken out. */
  jars: number;
  /** Spending in no envelope, also of purchases hidden from the person. */
  outside: number;
}

export interface EnvelopeState {
  given: number;
  /** Left from the month before, only in an envelope that keeps it. */
  carried: number;
  spent: number;
  left: number;
}

export interface MonthState {
  month: string;
  /** What came from the month before; below zero when more was spent than given. */
  passed: number;
  /** Money nobody gave to anything yet; below zero when more was given than there is. */
  pool: number;
  envelopes: Map<number, EnvelopeState>;
}

/**
 * The money to distribute = income + what passed on − everything given. What passes on: the undistributed money, what
 * envelopes gave back, less overspending nobody covered and spending in no envelope, as that money is gone. While a month
 * lasts, nothing is given back yet: it may still be spent.
 */
export function chain(months: MonthInput[], keeps: ReadonlySet<number>): MonthState[] {
  const out: MonthState[] = [];
  let passed = 0;
  let kept = new Map<number, number>();
  for (const m of months) {
    const envelopes = new Map<number, EnvelopeState>();
    let given = m.fixed.given + m.jars;
    let back = m.ended ? m.fixed.given - m.fixed.spent : 0;
    const next = new Map<number, number>();
    for (const [id, e] of m.envelopes) {
      const carried = kept.get(id) ?? 0;
      const left = e.given + carried - e.spent;
      envelopes.set(id, { given: e.given, carried, spent: e.spent, left });
      given += e.given;
      if (left < 0) back += left;
      else if (keeps.has(id)) next.set(id, left);
      else if (m.ended) back += left;
    }
    const pool = m.income + passed - given;
    out.push({ month: m.month, passed, pool, envelopes });
    passed = pool + back - m.outside;
    kept = next;
  }
  return out;
}

/**
 * Income a month is counted with. A month to come has the usual one. So has the present one until its first pay: without
 * at least half of the usual income a home would look broke on the first of every month.
 */
export function incomeOf(real: number, usual: number | null, when: 'past' | 'now' | 'coming') {
  if (usual === null || when === 'past') return { amount: real, usual: false };
  if (when === 'coming' || real * 2 < usual) return { amount: Math.max(real, usual), usual: true };
  return { amount: real, usual: false };
}

/** Average in whole grosze; null without anything to count. */
export const mean = (xs: number[]): number | null =>
  xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;

/** The first amount of an envelope: the usual spending up to full 10 zł. */
export const firstAmount = (usual: number) => Math.ceil(usual / 1000) * 1000;
