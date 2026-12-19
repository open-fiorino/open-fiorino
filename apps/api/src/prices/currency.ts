/** Pence, cents and agorot: quoted in hundredths of the currency. */
const MINOR: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
export const majorOf = (c: string) => MINOR[c] ?? c;
export const unitOf = (c: string) => (MINOR[c] ? 0.01 : 1);
