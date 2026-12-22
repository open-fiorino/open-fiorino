import { type TextKey, tr } from '../i18n/texts.js';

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

export const FIELD_LABELS: Record<FieldKey, TextKey> = {
  revenue: 'tax.fieldRevenue',
  cost: 'tax.fieldCosts',
  income: 'tax.fieldIncome',
  loss: 'tax.fieldLoss',
  deduction: 'tax.fieldPastLosses',
  base: 'tax.fieldBase',
  tax: 'tax.fieldTax',
  taxDue: 'tax.fieldTaxDue',
  divTax: 'tax.fieldDividendTax',
  divCredit: 'tax.fieldForeignTax',
  divDue: 'tax.fieldDividendDue',
  total: 'tax.fieldToPay',
};

export interface Source {
  rule: string;
  url: string;
}

/** A rule with its source; its text is read each time, in the language of the request. */
export const source = (rule: TextKey | (() => string), url: string): Source => ({
  get rule() {
    return typeof rule === 'function' ? rule() : tr(rule);
  },
  url,
});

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

export const disclaimer = () => tr('tax.disclaimer');

const PIT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf';
const ORDYNACJA = 'https://api.sejm.gov.pl/eli/acts/DU/2026/622/text.pdf';
const FORMS = 'https://www.gov.pl/web/finanse/pit-38';

const MF = 'https://podatki.gov.pl/media';
/**
 * The rate for a portfolio investor (a small part of a company) from article 10 of each treaty in force in 2024-2026,
 * for every market of `prices/symbols.ts`. Texts are those of the Ministry's list (the last of `SOURCES`), where there
 * is one with the changes of the MLI convention already in it.
 */
const TREATY: Record<string, Treaty> = {
  AT: { rate: 0.15, url: `${MF}/uu2nkvqt/at-pl-tekst-syntetyczny-mli-pl.pdf` },
  BE: { rate: 0.1, url: `${MF}/eo2dkoon/upo-polska-belgia-tekst-syntetyczny-mli-pl.pdf` },
  CH: {
    rate: 0.15,
    url: `${MF}/3qlc1i1f/20100420_szwajcaria_protokol_obwieszczenie_tekst_pl_niem_ang.pdf`,
  },
  CZ: { rate: 0.05, url: `${MF}/c4wpmoad/upo-pl-cz-tekst-syntetyczny-mli.pdf` },
  DE: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/2005/90/text.pdf' },
  DK: { rate: 0.15, url: `${MF}/er3dhpsg/upo-pl-dania-tekst-syntetyczny-mli-pl.pdf` },
  ES: { rate: 0.15, url: `${MF}/d0nlkedh/pl-es-konwencja-mli-tekst-syntetyczny-pl-es-kopia.pdf` },
  FI: { rate: 0.15, url: `${MF}/arhdnyjf/upo-pl-fin-tekst-syntetyczny-mli-2024.pdf` },
  FR: { rate: 0.15, url: `${MF}/wikpixqc/upo-pl-fr-tekst-syntetyczny-mli.pdf` },
  IE: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/1996/129/text.pdf' },
  IT: { rate: 0.1, url: `${MF}/4jejsxjb/wlochy-konwencja-tekst-polski-angielski.pdf` },
  NL: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/2003/2120/text.pdf' },
  NO: { rate: 0.15, url: `${MF}/omfl1a10/upo-polska-norwegia-tekst-syntetyczny_pl.pdf` },
  PT: { rate: 0.15, url: `${MF}/ywvagdzi/upo-pl-portugalia-tekst-syntetyczny-mli-pl.pdf` },
  SE: { rate: 0.15, url: `${MF}/autlaln5/szwecja-konwencja-tekst-polski-angielski-szwedzki.pdf` },
  UK: { rate: 0.1, url: `${MF}/dmklglvr/upo-pl-uk-mli-tekst-syntetyczny-pl.pdf` },
  US: { rate: 0.15, url: 'https://api.sejm.gov.pl/eli/acts/DU/1976/178/text.pdf' },
};

const SOURCES: Source[] = [
  source('tax.ruleSaleTax', PIT),
  source('tax.ruleNbp', PIT),
  source('tax.ruleFifo', PIT),
  source('tax.ruleLoss', PIT),
  source('tax.ruleDividends', PIT),
  source('tax.rulePayment', PIT),
  source('tax.ruleRounding', ORDYNACJA),
  source('tax.ruleForm', FORMS),
  source(
    'tax.ruleTreaties',
    'https://podatki.gov.pl/podatkowa-wspolpraca-miedzynarodowa/wykaz-umow-o-unikaniu-podwojnego-opodatkowania',
  ),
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
