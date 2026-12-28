/** Tax on the interest of a deposit, with the official sources it was read from. */

/** Act on personal income tax, consolidated text Dz.U. 2026 poz. 592. */
export const PIT_ACT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf';
/** Tax Ordinance, consolidated text Dz.U. 2026 poz. 622. */
export const ORDINANCE = 'https://api.sejm.gov.pl/eli/acts/DU/2026/622/text.pdf';

export const DEPOSIT_TAX = {
  /** 19% flat tax on interest of money kept on a deposit, taken by the bank: art. 30a ust. 1 pkt 3 of `PIT_ACT`. */
  rate: 0.19,
  rateSource: PIT_ACT,
  /** The base and the tax of art. 30a ust. 1 pkt 1–3 are rounded up to full grosze: art. 63 § 1a of `ORDINANCE`. */
  roundingSource: ORDINANCE,
} as const;
