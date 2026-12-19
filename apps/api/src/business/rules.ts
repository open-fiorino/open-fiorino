/**
 * Tax and ZUS rules of a sole trader per year, each with the official page it was read from.
 * A year missing here gets no reserve: the page says the rates are not confirmed yet.
 */
export interface Source {
  rule: string;
  url: string;
}

export interface HealthTier {
  /** Revenue from the start of the year up to this amount… */
  upTo: number;
  /** …makes this monthly contribution. */
  amount: number;
}

export interface BusinessRules {
  year: number;
  minimumWage: number;
  /** Social contributions: base of the full and of the preferential ones. */
  fullBase: number;
  preferentialBase: number;
  social: { pension: number; disability: number; sickness: number; accident: number; labourFund: number };
  health: {
    scale: number;
    linear: number;
    /** Lowest monthly health contribution on the scale and the flat tax, January apart. */
    minimum: number;
    /** January closes the previous contribution year, with its lower minimum. */
    minimumJanuary: number;
    lump: HealthTier[];
    /** Paid health contributions the flat tax may deduct in a year. */
    linearLimit: number;
    /** Share of paid health contributions a lump sum deducts from revenue. */
    lumpShare: number;
  };
  pit: { threshold: number; low: number; high: number; reducing: number; linear: number };
  lumpRates: number[];
  vat: number;
  /** Day of the next month the payment is due. */
  due: { zus: number; pit: number; vat: number };
  sources: Source[];
}

const ZUS_RATES =
  'https://www.zus.pl/baza-wiedzy/skladki-wskazniki-odsetki/skladki/wysokosc-skladek-na-ubezpieczenia-spoleczne';
const ZUS_FIRMS = 'https://www.biznes.gov.pl/pl/portal/00274';
const HEALTH = 'https://www.biznes.gov.pl/pl/portal/001052';
const DEDUCTIONS = 'https://www.biznes.gov.pl/pl/portal/00230';
const PIT_RATES = 'https://podatki.gov.pl/podatki-firmowe/pit/stawki-i-limity';
const PIT_DUE = 'https://podatki.gov.pl/poradniki-i-informatory/rozpoczecie-dzialalnosci-gospodarczej';
const VAT = 'https://podatki.gov.pl/podatki-firmowe/vat/informacje-podstawowe';

export const RULES: Record<number, BusinessRules> = {
  2026: {
    year: 2026,
    minimumWage: 4806,
    fullBase: 5652,
    preferentialBase: 1441.8,
    social: { pension: 0.1952, disability: 0.08, sickness: 0.0245, accident: 0.0167, labourFund: 0.0245 },
    health: {
      scale: 0.09,
      linear: 0.049,
      minimum: 432.54,
      minimumJanuary: 314.96,
      lump: [
        { upTo: 60_000, amount: 498.35 },
        { upTo: 300_000, amount: 830.58 },
        { upTo: Infinity, amount: 1495.04 },
      ],
      linearLimit: 14_100,
      lumpShare: 0.5,
    },
    pit: { threshold: 120_000, low: 0.12, high: 0.32, reducing: 3600, linear: 0.19 },
    lumpRates: [17, 15, 14, 12, 10, 8.5, 5.5, 3, 2],
    vat: 0.23,
    due: { zus: 20, pit: 20, vat: 25 },
    sources: [
      { rule: 'Składki społeczne: podstawy 5 652 zł i 1 441,80 zł, stawki i kwoty na 2026', url: ZUS_RATES },
      {
        rule: 'Bez Funduszu Pracy przy składkach preferencyjnych; Mały ZUS Plus od 30% do 60%; termin 20.',
        url: ZUS_FIRMS,
      },
      {
        rule: 'Zdrowotna: 9% na skali, 4,9% na liniowym, progi ryczałtu, limit 14 100 zł, 50% na ryczałcie',
        url: HEALTH,
      },
      { rule: 'Najniższa zdrowotna 432,54 zł od lutego, 314,96 zł za styczeń 2026', url: ZUS_RATES },
      {
        rule: 'Odliczenie składek społecznych od dochodu albo od przychodu na ryczałcie; FP tylko w kosztach',
        url: DEDUCTIONS,
      },
      {
        rule: 'Skala 12% i 32% powyżej 120 000 zł, kwota zmniejszająca 3 600 zł, liniowy 19%, stawki ryczałtu',
        url: PIT_RATES,
      },
      { rule: 'Zaliczka na podatek do 20. dnia za poprzedni miesiąc', url: PIT_DUE },
      { rule: 'VAT 23%, do 25. dnia po miesiącu albo po kwartale', url: VAT },
    ],
  },
};

export const DISCLAIMER =
  'To szacunek do odkładania pieniędzy z danych w aplikacji, a nie deklaracja ani księgowość. Kwoty ustala księgowa.';
