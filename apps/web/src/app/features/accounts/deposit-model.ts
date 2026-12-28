import { tr } from '../../core/i18n';
import { day, type Option, quantity } from '../../ui';

export type Capitalization = 'end' | 'monthly' | 'quarterly' | 'yearly';
export type Outcome = 'paid' | 'renewed' | 'broken';

/** A transfer of a bank account that opened or ended a deposit, or may have. */
export interface DepositTransfer {
  id: number;
  date: string;
  amount: number;
  accountId: number;
  accountName: string;
  description: string;
}

/** What a deposit gives at its end, as `GET /api/deposits/outlook` counts it. */
export interface Outlook {
  endOn: string;
  days: number;
  interest: number;
  tax: number;
  atEnd: number;
}

/** A term deposit, as `GET /api/deposits` gives it. */
export interface Deposit {
  id: number;
  bank: string;
  currency: string;
  level: 'full' | 'balance';
  status: 'coming' | 'open' | 'waiting' | 'closed';
  /** Today's value with interest after tax; null before the first day and once the money came back. */
  value: number | null;
  pln: number | null;
  endOn: string | null;
  canChange: boolean;
  /** Null when the person sees the deposit only by its value. */
  full: null | {
    owner: number | null;
    ownerName: string | null;
    amount: number;
    rate: number;
    startOn: string;
    capitalization: Capitalization;
    earned: number | null;
    outlook: Outlook;
    brokenOffer: number | null;
    outcome: Outcome | null;
    closedOn: string | null;
    received: number | null;
    renewedFrom: number | null;
    renewedTo: number | null;
    startTx: DepositTransfer | null;
    endTx: DepositTransfer | null;
  };
}

export interface DepositList {
  deposits: Deposit[];
  /** Today's value in zloty of the deposits counted today. */
  total: number;
  /** Deposits in another currency without a rate today, left out of the total. */
  unrated: number;
}

export const CAPITALIZATION_NAMES: Record<Capitalization, string> = {
  end: tr('deposits.capitalizationEnd'),
  monthly: tr('deposits.capitalizationMonthly'),
  quarterly: tr('deposits.capitalizationQuarterly'),
  yearly: tr('deposits.capitalizationYearly'),
};

export const CAPITALIZATIONS: Option<Capitalization>[] = (
  ['end', 'monthly', 'quarterly', 'yearly'] as const
).map((value) => ({ value, label: CAPITALIZATION_NAMES[value] }));

export const OUTCOMES: Option<Outcome>[] = [
  { value: 'paid', label: tr('deposits.outcomePaid') },
  { value: 'renewed', label: tr('deposits.outcomeRenewed') },
  { value: 'broken', label: tr('deposits.outcomeBroken') },
];

/** `5,25%` a year. */
export const rateText = (rate: number) => `${quantity(rate)}%`;

/** Whose the deposit is, or that it belongs to the whole household; empty when not seen in full. */
export function ownerText(d: Deposit): string {
  if (!d.full) return '';
  return d.full.owner === null ? tr('deposits.shared') : (d.full.ownerName ?? '');
}

/** One line of what the deposit is doing now, beside its bank. */
export function statusText(d: Deposit): string {
  const f = d.full;
  if (!f || !d.endOn) return '';
  if (d.status === 'coming') return tr('deposits.startsOn', { day: day(f.startOn) });
  if (d.status === 'waiting') return tr('deposits.waitingSince', { day: day(d.endOn) });
  if (d.status === 'open') return tr('deposits.untilDay', { day: day(d.endOn) });
  const on = day(f.closedOn!);
  if (f.outcome === 'renewed') return tr('deposits.renewedOn', { day: on });
  if (f.outcome === 'broken') return tr('deposits.brokenOn', { day: on });
  return tr('deposits.paidOn', { day: on });
}

/** Deposits still counted, or to be, and those that ended. */
export function split(list: readonly Deposit[]): { open: Deposit[]; closed: Deposit[] } {
  return {
    open: list.filter((d) => d.status !== 'closed'),
    closed: list.filter((d) => d.status === 'closed'),
  };
}

/** A transfer as one line of a choice: `Konto główne, 2 stycznia 2026`. */
export const transferText = (t: DepositTransfer) => `${t.accountName}, ${day(t.date)}`;

/**
 * What the end window starts with for an outcome: the day the money came back (the day after the last one, or today
 * when broken before it) and what came.
 */
export function endDefaults(
  d: Deposit,
  outcome: Outcome,
  today: string,
): { closedOn: string; received: number } {
  const f = d.full!;
  const after = dayAfter(d.endOn!);
  if (outcome === 'broken') {
    const on = today > f.startOn && today <= d.endOn! ? today : d.endOn!;
    return { closedOn: on, received: f.brokenOffer ?? f.amount };
  }
  return { closedOn: after, received: f.outlook.atEnd };
}

/** The ISO day after `iso`. */
export const dayAfter = (iso: string) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
