/**
 * `x` times 10^d, rounded half away from zero; toPrecision drops float noise such as 1.005 * 100 = 100.49999999999999.
 * It is slow and almost every amount is whole after the multiplication, so only the others go through it.
 */
const scaled = (x: number, d: number) => {
  const y = x * 10 ** d;
  const whole = Math.round(y);
  if (Math.abs(y - whole) < 1e-6 && Math.abs(y) < 1e9) return whole || 0;
  return Math.sign(x) * Math.round(Number(Math.abs(y).toPrecision(15))) || 0;
};
/** Zloty to whole grosze. */
export const grosze = (x: number) => scaled(x, 2);
/** Whole grosze to zloty. */
export const fromGrosze = (g: number) => g / 100;
/** Zloty rounded to the grosz. */
export const round2 = (x: number) => scaled(x, 2) / 100;
/** `x` rounded to `d` decimal places. */
export const round = (x: number, d = 2) => scaled(x, d) / 10 ** d;
/** Exact sum of zloty amounts, added up in grosze. */
export const sumMoney = (xs: number[]) => xs.reduce((s, x) => s + grosze(x), 0) / 100;
