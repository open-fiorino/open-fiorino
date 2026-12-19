/**
 * Bonds listed on Catalyst: two or three characters of the issuer, then the month and year of
 * redemption, e.g. `ABC0628.PL`. Retail treasury bonds are not listed and look different (`EDO0534@…`).
 */
const LISTED = /^([A-Z0-9]{2,3}(?:0[1-9]|1[0-2])\d{2})\.(?:PL|WA)$/;

/** `ABC0628` for `ABC0628.PL` or `ABC0628.WA`; null for anything that is not a listed bond. */
export const catalystName = (symbol: string): string | null =>
  LISTED.exec(symbol.trim().toUpperCase())?.[1] ?? null;

/**
 * Catalyst quotes bonds in percent of their nominal value. The nominal (100, 1000, 10 000 zł…) is the
 * power of ten closest to what one bond costs, as bonds change hands near it.
 */
export const nominalOf = (price: number | null | undefined): number =>
  price && price > 0 ? 100 * 10 ** Math.max(0, Math.round(Math.log10(price / 100))) : 100;
