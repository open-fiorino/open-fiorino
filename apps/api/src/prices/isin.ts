import type { Found } from './sources.js';

/** Largest Warsaw shares: ISIN -> ticker. Checked against the price source's ISIN search. */
const GPW: Record<string, string> = {
  PLPKN0000018: 'PKN',
  PLPKO0000016: 'PKO',
  PLPZU0000011: 'PZU',
  PLPEKAO00016: 'PEO',
  PLKGHM000017: 'KGH',
  PLLPP0000011: 'LPP',
  PLOPTTC00011: 'CDR',
  LU2237380790: 'ALE',
  PLDINPL00011: 'DNP',
  PLPGER000010: 'PGE',
  PLBRE0000012: 'MBK',
  PLTLKPL00017: 'OPL',
  PLCFRPT00013: 'CPS',
  PLJSW0000015: 'JSW',
  PLKRK0000010: 'KRU',
  PLKETY000011: 'KTY',
  PLBUDMX00013: 'BDX',
  PLALIOR00045: 'ALR',
  NL0015000AU7: 'PCO',
  PLTAURN00011: 'TPE',
  PLENEA000013: 'ENA',
  PLSOFTB00016: 'ACP',
  PLBIG0000016: 'MIL',
  PLBSK0000017: 'ING',
  PLLVTSF00010: 'TXT',
  PLBNFTS00018: 'BFT',
  PLBH00000012: 'BHW',
};

/** Upper-cased ISIN when the text is one with a valid check digit, else null. */
export function cleanIsin(text: string | null | undefined): string | null {
  const s = (text ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)) return null;
  const digits = s.replace(/[A-Z]/g, (c) => String(parseInt(c, 36)));
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d *= 2;
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0 ? s : null;
}

export const knownIsin = (isin: string): string | null => (GPW[isin] ? `${GPW[isin]}.PL` : null);

const BY_TICKER = new Map(Object.entries(GPW).map(([isin, ticker]) => [`${ticker}.PL`, isin]));
/** The ISIN of one of the largest Warsaw shares. */
export const isinOf = (symbol: string): string | null => BY_TICKER.get(symbol) ?? null;

/** The search hit for an ISIN: on the market the broker's symbol points at, else the first one. */
export function pickFound(found: Found[], market: string | null): string | null {
  const same = market ? found.find((f) => f.symbol.endsWith(`.${market}`)) : undefined;
  return (same ?? found[0])?.symbol ?? null;
}
