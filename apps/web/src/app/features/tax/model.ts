import { tr } from '../../core/i18n';

export interface Rate {
  rate: number;
  date: string;
}

export interface SalePart {
  date: string;
  quantity: number;
  amount: number;
  currency: string;
  rate: Rate | null;
  cost: number;
}

export interface Sale {
  id: number;
  date: string;
  account: string;
  symbol: string;
  name: string;
  quantity: number;
  amount: number;
  currency: string;
  rate: Rate | null;
  revenue: number;
  cost: number;
  fees: number;
  result: number;
  bought: SalePart[];
}

export interface Loss {
  year: number;
  amount: number;
  deducted: number;
  left: number;
  limit: number;
  used: number;
  source: 'manual' | 'computed';
  gap: number | null;
}

export interface DividendRow {
  date: string;
  symbol: string;
  name: string;
  country: string | null;
  gross: number;
  withheld: number;
  treatyRate: number | null;
  credit: number;
}

export interface Field {
  key: string;
  label: string;
  field: string | null;
  amount: number;
}

export interface Pit38 {
  year: number;
  complete: boolean;
  missing: { date: string; account: string; symbol: string; text: string }[];
  sales: Sale[];
  revenue: number;
  cost: number;
  fees: number;
  income: number;
  loss: number;
  losses: Loss[];
  deduction: number;
  base: number;
  tax: number;
  taxDue: number;
  dividends: {
    rows: DividendRow[];
    gross: number;
    tax: number;
    credit: number;
    due: number;
    polish: number;
  };
  total: number;
  fields: Field[];
  form: string | null;
  deadline: string;
  ratePct: number;
  sources: { rule: string; url: string }[];
  treaty: Record<string, { rate: number; url: string }>;
  disclaimer: string;
  pit8c: {
    revenue: number | null;
    cost: number | null;
    revenueDiff: number | null;
    costDiff: number | null;
  } | null;
  manualLosses: { year: number; amount: number; deducted: number }[];
}

export interface TaxYear {
  year: number;
  supported: boolean;
}

/** Year to open: this one if it has rules, else the newest that has. */
export function defaultYear(years: TaxYear[]): number | null {
  return years.find((y) => y.supported)?.year ?? null;
}

/** Sum of the rows, in groszy, so it can be checked against the form to the grosz. */
export const cents = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0) / 100;

export const COUNTRIES: Record<string, string> = {
  US: tr('common.countryUs'),
  DE: tr('tax.countryGermany'),
  NL: tr('tax.countryNetherlands'),
  IE: tr('tax.countryIreland'),
  UK: tr('tax.countryUk'),
  FR: tr('tax.countryFrance'),
  AT: tr('tax.countryAustria'),
  BE: tr('tax.countryBelgium'),
  CH: tr('tax.countrySwitzerland'),
  CZ: tr('tax.countryCzechia'),
  DK: tr('tax.countryDenmark'),
  ES: tr('tax.countrySpain'),
  FI: tr('tax.countryFinland'),
  IT: tr('tax.countryItaly'),
  NO: tr('tax.countryNorway'),
  PT: tr('tax.countryPortugal'),
  SE: tr('tax.countrySweden'),
};
