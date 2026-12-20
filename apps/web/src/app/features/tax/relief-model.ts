import { money, type MeterPart } from '../../ui';
import { tr } from '../../core/i18n';

/** How the person's income is taxed: scale, linear, lump sum on revenue or a tax card. */
export type TaxForm = 'scale' | 'linear' | 'lump' | 'card';

export interface ReliefAccount {
  id: number;
  name: string;
  broker: string;
  counted: number;
  stated: number | null;
  paid: number;
  canChange: boolean;
}

export interface Limit {
  limit: number;
  paid: number;
  left: number;
  over: number;
  share: number;
  accounts: ReliefAccount[];
}

export interface IkzeLimit extends Limit {
  benefit: number;
  fullBenefit: number;
}

export type Payer = 'self' | 'employer' | 'state';
export type Split = Record<Payer, number>;

export interface PpkAccount {
  id: number;
  name: string;
  broker: string;
  value: number | null;
  year: Split;
  total: Split;
}

export interface ReliefPerson {
  id: number;
  name: string;
  tone: number;
  me: boolean;
  settings: { form: TaxForm; rate: number; business: boolean; saved: boolean };
  ike: Limit | null;
  ikze: IkzeLimit | null;
  ppk: PpkAccount[];
  oki: OkiAccount[];
}

export interface OkiAccount {
  id: number;
  name: string;
  broker: string;
  value: number;
  /** Value above the tax-free threshold. */
  above: number;
}

export interface Oki {
  start: string;
  investments: number;
  savings: number;
  /** Tax on the value above the threshold in the year shown; null when not set yet. */
  rate: number | null;
  url: string;
}

export interface Term {
  /** Shown with the deposit limits or with the taxes. */
  about: 'limits' | 'taxes';
  date: string;
  text: string;
  days: number;
}

export interface Source {
  rule: string;
  url: string;
}

export interface Relief {
  year: number;
  years: number[];
  today: string;
  deadline: string;
  terms: Term[];
  limits: { ike: number; ikze: number; ikzeBusiness: number | null; rates: Record<TaxForm, number[]> };
  ppk: { welcome: number; annual: number; url: string };
  oki: Oki | null;
  sources: Source[];
  people: ReliefPerson[];
}

export const PAYER_NAMES: Record<Payer, string> = {
  self: tr('tax.employeeDeposits'),
  employer: tr('tax.employer'),
  state: tr('tax.state'),
};

const whole = (x: number) => money(x, { digits: x % 1 ? 2 : 0 });

/** The bar of a limit; red once it goes over. */
export function bar(l: Pick<Limit, 'limit' | 'paid'>): MeterPart[] {
  if (l.limit <= 0) return [];
  return l.paid > l.limit ? [{ share: 1, tone: 'err' }] : [{ share: l.paid / l.limit, tone: 'dark' }];
}

/** What a limit says in words: left, used up or over. */
export function status(l: Pick<Limit, 'limit' | 'paid'>): { text: string; over: boolean } {
  const left = Math.round((l.limit - l.paid) * 100) / 100;
  if (left < 0) return { text: tr('tax.exceededBy', { over: whole(-left) }), over: true };
  if (left === 0) return { text: tr('tax.limitUsed'), over: false };
  return { text: tr('tax.leaves', { left: whole(left) }), over: false };
}

/** What each kind of account is, under "Czym jest…". */
export const ABOUT = { ike: tr('tax.ikeText'), ikze: tr('tax.ikzeText') } as const;

/** "za 9 dni", "dziś", "minął 3 dni temu" */
export function inDays(days: number): string {
  if (days === 0) return tr('common.today');
  if (days === 1) return tr('tax.tomorrow');
  if (days > 0) return tr('tax.inDays', { days });
  if (days === -1) return tr('tax.yesterday');
  return tr('tax.daysAgo', { days: -days });
}
