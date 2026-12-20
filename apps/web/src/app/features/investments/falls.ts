/** Falls of a portfolio from its highest point. Pure; the method is in `docs/returns.md`. */
export interface Fall {
  /** The last day at the top, the lowest day and the day it was made up for; null: not yet. */
  peak: string;
  bottom: string;
  back: string | null;
  /** How much was lost at the bottom: 0.2 is a fifth. */
  depth: number;
}

/** Differences this small come from counting, not from prices. */
const NOTHING = 1e-9;

/** How far below its highest point so far the line is on each day: 0 at the top, -0.2 a fifth below. */
export function belowPeak(line: number[]): number[] {
  let peak = 0;
  return line.map((x) => {
    peak = Math.max(peak, x);
    return peak > 0 && x < peak * (1 - NOTHING) ? x / peak - 1 : 0;
  });
}

/** Every fall, oldest first. One starts at the last day of a top and ends when the line is at least as high again. */
export function falls(dates: string[], line: number[]): Fall[] {
  const out: Fall[] = [];
  let peak = 0;
  let now: Fall | null = null;
  belowPeak(line).forEach((x, i) => {
    if (x === 0) {
      if (now) now.back = dates[i]!;
      now = null;
      peak = i;
      return;
    }
    if (!now) out.push((now = { peak: dates[peak]!, bottom: dates[i]!, back: null, depth: 0 }));
    if (-x > now.depth) Object.assign(now, { bottom: dates[i], depth: -x });
  });
  return out;
}

/** The rise needed to be at the top again after a fall: 25% after a loss of a fifth. */
export const riseBack = (depth: number) => 1 / (1 - depth) - 1;
