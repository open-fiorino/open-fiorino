/** How long savings last and how far it is to living on them for good. Pure; described in `docs/reports.md`. */
export interface Runway {
  /** Whole months the money lasts, without any growth; Infinity when nothing is spent. */
  months: number;
  /** Yearly spending ÷ the part taken out each year. */
  fire: number;
  /** Part of that amount already there, 0 to 1 and more. */
  part: number;
}

/** `rate`: percent taken out a year. null when spending or the rate is not given. */
export function runway(have: number, spending: number | null, rate: number | null): Runway | null {
  if (spending === null || spending < 0 || !rate || rate <= 0) return null;
  const own = Math.max(0, have);
  const fire = (spending * 12) / (rate / 100);
  return {
    months: spending ? Math.floor(own / spending + 1e-9) : Infinity,
    fire,
    part: fire ? own / fire : 1,
  };
}
