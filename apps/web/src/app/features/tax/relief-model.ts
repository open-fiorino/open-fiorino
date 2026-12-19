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

/** The bar of a limit: paid so far, then the planned deposit; red once it goes over. */
export function bar(l: Pick<Limit, 'limit' | 'paid'>, plan = 0): MeterPart[] {
  if (l.limit <= 0) return [];
  const after = l.paid + plan;
  if (after > l.limit) return [{ share: 1, tone: 'err' }];
  const parts: MeterPart[] = [{ share: l.paid / l.limit, tone: 'dark' }];
  if (plan > 0) parts.push({ share: plan / l.limit, tone: 'light' });
  return parts;
}

/** What a limit says in words: left, used up or over, also after a planned deposit. */
export function status(l: Pick<Limit, 'limit' | 'paid'>, plan = 0): { text: string; over: boolean } {
  const after = Math.round((l.paid + plan) * 100) / 100;
  if (after > l.limit) {
    const text = tr('tax.exceededBy', { after: whole(after - l.limit) });
    return { text: plan > 0 ? tr('tax.afterDeposit', { text }) : tr('tax.attention', { text }), over: true };
  }
  if (after === l.limit)
    return { text: plan > 0 ? tr('tax.willUseLimit') : tr('tax.limitUsed'), over: false };
  const left = whole(l.limit - after);
  return { text: plan > 0 ? tr('tax.willLeave', { left }) : tr('tax.leaves', { left }), over: false };
}

/** Quick picks of a planned deposit: round amounts below what is left, and the rest of the limit. */
export function planChoices(left: number): number[] {
  if (left <= 0) return [];
  const round = [1000, 2000, 5000].filter((x) => x < left);
  return [...round.slice(0, 2), Math.round(left * 100) / 100];
}

/** "za 9 dni", "dziś", "minął 3 dni temu" */
export function inDays(days: number): string {
  if (days === 0) return tr('common.today');
  if (days === 1) return tr('tax.tomorrow');
  if (days > 0) return tr('tax.inDays', { days });
  if (days === -1) return tr('tax.yesterday');
  return tr('tax.daysAgo', { days: -days });
}

/** Days before a tax date for the reminder asked for beside it. */
const REMIND_LEAD = 3;

/** The day of the reminder of a tax date: a few days ahead, but never before today. */
export function remindDay(date: string, today: string): string {
  const d = new Date(Date.parse(date) - REMIND_LEAD * 86_400_000).toISOString().slice(0, 10);
  return d < today ? today : d;
}
