/**
 * PIT-38 rules per tax year, each with the official source it was read from.
 * A year missing here is not counted; a form without confirmed field numbers shows amounts only.
 */
export type FieldKey =
  | 'revenue'
  | 'cost'
  | 'income'
  | 'loss'
  | 'deduction'
  | 'base'
  | 'tax'
  | 'taxDue'
  | 'divTax'
  | 'divCredit'
  | 'divDue'
  | 'total';

export const FIELD_LABELS: Record<FieldKey, string> = {
  revenue: 'Przychód ze sprzedaży',
  cost: 'Koszty uzyskania przychodu',
  income: 'Dochód',
  loss: 'Strata',
  deduction: 'Straty z lat ubiegłych',
  base: 'Podstawa opodatkowania',
  tax: 'Podatek',
  taxDue: 'Podatek należny',
  divTax: 'Dywidendy zagraniczne: podatek 19%',
  divCredit: 'Podatek zapłacony za granicą',
  divDue: 'Dywidendy zagraniczne: do zapłaty',
  total: 'Podatek do zapłaty',
};

export interface Source {
  rule: string;
  url: string;
}

export interface Treaty {
  /** Most tax the other country may take from a dividend under the treaty. */
  rate: number;
  url: string;
}

export interface YearRules {
  year: number;
  rate: number;
  /** A loss is deducted over this many following years… */
  lossYears: number;
  /** …at most this share of it in one year… */
  lossShare: number;
  /** …or once up to this amount; the one-off applies to losses from 2019 on, all a supported year can reach. */
  lossOnce: number;
  deadline: string;
  form: string | null;
  fields: Partial<Record<FieldKey, string>> | null;
  treaty: Record<string, Treaty>;
  sources: Source[];
}

export const DISCLAIMER =
  'To wyliczenie pomocnicze z danych w aplikacji, a nie doradztwo podatkowe. Za zeznanie odpowiada podatnik.';

const PIT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf';
const ORDYNACJA = 'https://api.sejm.gov.pl/eli/acts/DU/2026/622/text.pdf';
const FORMS = 'https://www.gov.pl/web/finanse/pit-38';

/** Rate for a portfolio investor (less than 10% of the company). France: treaty status not confirmed. */
const TREATY: Record<string, Treaty> = {
  US: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/1976/178/text.pdf' },
  DE: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/2005/90/text.pdf' },
  NL: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/2003/2120/text.pdf' },
  IE: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/1996/129/text.pdf' },
  UK: { rate: 0.1, url: 'https://www.podatki.gov.pl/media/dmklglvr/upo-pl-uk-mli-tekst-syntetyczny-pl.pdf' },
};

const SOURCES: Source[] = [
  {
    rule: 'Podatek 19% od dochodu ze sprzedaży papierów wartościowych (art. 30b ust. 1 ustawy o PIT)',
    url: PIT,
  },
  {
    rule: 'Kurs średni NBP z ostatniego dnia roboczego przed przychodem lub kosztem (art. 11a ust. 1–3)',
    url: PIT,
  },
  {
    rule: 'Najpierw sprzedają się najwcześniej kupione, osobno na każdym rachunku (art. 24 ust. 10)',
    url: PIT,
  },
  { rule: 'Strata: przez 5 lat, do 50% rocznie albo raz do 5 000 000 zł (art. 9 ust. 3)', url: PIT },
  {
    rule: 'Dywidendy z zagranicy: 19% minus podatek zapłacony za granicą, najwyżej 19% (art. 30a ust. 1 pkt 4 i ust. 9)',
    url: PIT,
  },
  { rule: 'Zeznanie i zapłata do 30 kwietnia następnego roku (art. 45 ust. 1, 1a i 4)', url: PIT },
  { rule: 'Zaokrąglanie do pełnych złotych (Ordynacja podatkowa art. 63 § 1)', url: ORDYNACJA },
  { rule: 'Wzory formularza PIT-38 i numery pól', url: FORMS },
  {
    rule: 'Umowy o unikaniu podwójnego opodatkowania',
    url: 'https://podatki.gov.pl/podatkowa-wspolpraca-miedzynarodowa/wykaz-umow-o-unikaniu-podwojnego-opodatkowania',
  },
];

const BASE = {
  rate: 0.19,
  lossYears: 5,
  lossShare: 0.5,
  lossOnce: 5_000_000,
  treaty: TREATY,
  sources: SOURCES,
};

/** PIT-38(18) serves both 2025 and 2026; its row for exempt income moved every later field by two. */
const FORM_18: Partial<Record<FieldKey, string>> = {
  revenue: 'C · poz. 20 i 26',
  cost: 'C · poz. 21 i 27',
  income: 'C · poz. 28',
  loss: 'C · poz. 29',
  deduction: 'D · poz. 30',
  base: 'D · poz. 31',
  tax: 'D · poz. 33',
  taxDue: 'D · poz. 35',
  divTax: 'G · poz. 47',
  divCredit: 'G · poz. 48',
  divDue: 'G · poz. 49',
  total: 'G · poz. 51',
};

const FORM_17: Partial<Record<FieldKey, string>> = {
  revenue: 'C · poz. 20 i 24',
  cost: 'C · poz. 21 i 25',
  income: 'C · poz. 26',
  loss: 'C · poz. 27',
  deduction: 'D · poz. 28',
  base: 'D · poz. 29',
  tax: 'D · poz. 31',
  taxDue: 'D · poz. 33',
  divTax: 'G · poz. 45',
  divCredit: 'G · poz. 46',
  divDue: 'G · poz. 47',
  total: 'G · poz. 49',
};

export const RULES: YearRules[] = [
  { ...BASE, year: 2026, deadline: '2027-04-30', form: 'PIT-38(18)', fields: FORM_18 },
  { ...BASE, year: 2025, deadline: '2026-04-30', form: 'PIT-38(18)', fields: FORM_18 },
  { ...BASE, year: 2024, deadline: '2025-04-30', form: 'PIT-38(17)', fields: FORM_17 },
];

export const rulesFor = (year: number) => RULES.find((r) => r.year === year);
