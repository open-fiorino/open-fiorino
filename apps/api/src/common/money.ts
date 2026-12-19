/** Zloty to whole grosze. */
export const grosze = (x: number) => Math.round(x * 100);
/** Whole grosze to zloty. */
export const fromGrosze = (g: number) => g / 100;
/** Zloty rounded to the grosz. */
export const round2 = (x: number) => Math.round(x * 100) / 100;
/** `x` rounded to `d` decimal places. */
export const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
/** Exact sum of zloty amounts, added up in grosze. */
export const sumMoney = (xs: number[]) => xs.reduce((s, x) => s + grosze(x), 0) / 100;
