/** Pence, cents and agorot: quoted in hundredths of the currency. */
const MINOR: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
/** SQL twins of `majorOf` and `unitOf` for a column or expression with a currency. */
const minorCase = (to: (c: string) => string) =>
  Object.keys(MINOR)
    .map((c) => `WHEN '${c}' THEN ${to(c)}`)
    .join(' ');
export const majorSql = (c: string) => `CASE ${c} ${minorCase((m) => `'${MINOR[m]}'`)} ELSE ${c} END`;
export const unitSql = (c: string) => `CASE ${c} ${minorCase(() => '0.01')} ELSE 1 END`;

export const majorOf = (c: string) => MINOR[c] ?? c;
export const unitOf = (c: string) => (MINOR[c] ? 0.01 : 1);
