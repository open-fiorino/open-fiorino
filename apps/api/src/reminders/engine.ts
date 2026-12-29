import { addDays, monthEnd } from '../common/dates.js';
import type { FeatureId } from '../layout/engine.js';
import type { Budget } from '../savings/engine.js';
import { locale, ownAmount, tr } from '../i18n/texts.js';

export const KINDS = [
  'own',
  'ike',
  'pit',
  'payment',
  'statement',
  'bank',
  'envelope',
  'loan',
  'rate',
  'price',
  'deposit',
] as const;
export type ReminderKind = (typeof KINDS)[number];

/** Days before the end of the year when the IKE and IKZE reminder shows. */
const IKE_LEAD = 14;
/** Days before the deadline of the yearly tax return when its reminder shows. */
const PIT_LEAD = 14;
/** Days before a regular payment or a loan instalment when its reminder shows. */
export const PAYMENT_LEAD = 3;

/** Days before the last day of a term deposit when its reminder shows. */
export const DEPOSIT_LEAD = 7;

/** Days before the end of a fixed interest period when its reminder shows. */
const RATE_LEAD = 60;

/** Days an old statement keeps showing; it has no end of its own. */
export const STATEMENT_SHOWS = 30;

/** One reminder as it may show: from its first day until its last one (null: until closed). */
export interface Reminder {
  key: string;
  kind: ReminderKind;
  text: string;
  /** The short name of the row on the dashboard, and the second line beside the days left. */
  title: string;
  note: string | null;
  /** The day it is about, for a leaf of the calendar; null for a thing without one. */
  date: string | null;
  amount: number | null;
  from: string;
  until: string | null;
  /** The pillar it belongs to; null shows it whatever is on. */
  feature: FeatureId | null;
  link: string | null;
  action: string | null;
}

/** What a person did with a reminder that is made from data. */
export interface Mark {
  key: string;
  snoozedUntil: string | null;
  closed: boolean;
}

/** The reminders of `day`: not switched off, of a pillar that is on, not closed and not put off past it. */
export function due(
  list: Reminder[],
  marks: Mark[],
  day: string,
  off: readonly ReminderKind[],
  on: (f: FeatureId) => boolean,
): Reminder[] {
  const markOf = new Map(marks.map((m) => [m.key, m]));
  return list
    .filter((r) => {
      const m = markOf.get(r.key);
      return (
        !off.includes(r.kind) &&
        (r.feature === null || on(r.feature)) &&
        r.from <= day &&
        (r.until === null || day <= r.until) &&
        !m?.closed &&
        (!m?.snoozedUntil || m.snoozedUntil <= day)
      );
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.text.localeCompare(b.text, 'pl'));
}

/** `24 grudnia`, with the year only when it differs from `day`'s. */
export function dayText(iso: string, day: string): string {
  const sameYear = iso.slice(0, 4) === day.slice(0, 4);
  return new Intl.DateTimeFormat(locale(), {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
}

const zl = (x: number) =>
  tr('reminders.zloty', {
    amount: ownAmount(
      new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
        Math.abs(x),
      ),
    ),
  });

/** The last days for IKE and IKZE deposits of `day`'s year, for someone who has such an account. */
/** `kinds`: which of IKE and IKZE the person has. */
export function ikeReminder(day: string, kinds: ('ike' | 'ikze')[]): Reminder | null {
  if (!kinds.length) return null;
  const names = (['ike', 'ikze'] as const)
    .filter((k) => kinds.includes(k))
    .map((k) => k.toUpperCase())
    .join(tr('reminders.and'));
  const year = day.slice(0, 4);
  const end = `${year}-12-31`;
  return {
    key: `ike:${year}`,
    kind: 'ike',
    text: tr('reminders.relief', { end: dayText(end, day), year, names }),
    title: tr('reminders.reliefTitle', { names }),
    note: null,
    date: end,
    amount: null,
    from: addDays(end, -IKE_LEAD),
    until: end,
    feature: 'investing',
    link: '/investments/accounts',
    action: tr('reminders.limits'),
  };
}

/** The yearly tax return for the year before `day`'s; `deadline` gives the last day for a tax year. */
export function pitReminder(day: string, deadline: (taxYear: number) => string): Reminder {
  const taxYear = Number(day.slice(0, 4)) - 1;
  const end = deadline(taxYear);
  return {
    key: `pit:${taxYear}`,
    kind: 'pit',
    text: tr('reminders.taxReturn', { taxYear, end: dayText(end, day) }),
    title: tr('reminders.taxReturnTitle', { taxYear }),
    note: null,
    date: end,
    amount: null,
    from: addDays(end, -PIT_LEAD),
    until: end,
    feature: 'investing',
    link: '/tax',
    action: 'PIT-38',
  };
}

export interface Payment {
  date: string;
  kind: 'payment' | 'income' | 'price' | 'loan';
  name: string;
  amount: number;
  billId: number | null;
  loanId: number | null;
}

/** Regular payments and loan instalments, each from a few days before its date until the date. */
export function paymentReminders(events: Payment[], day: string): Reminder[] {
  return events
    .filter((e) => e.kind !== 'income')
    .map((e) => {
      const loan = e.kind === 'loan';
      return {
        key: loan ? `loan:${e.loanId}:${e.date}` : `bill:${e.billId}:${e.date}`,
        kind: loan ? ('loan' as const) : ('payment' as const),
        text: `${loan ? tr('reminders.loanInstallment') : tr('reminders.payment')} ${e.name}: ${zl(e.amount)}, ${dayText(e.date, day)}`,
        title: loan ? tr('reminders.installmentTitle', { name: e.name }) : e.name,
        note: null,
        date: e.date,
        amount: Math.abs(e.amount),
        from: addDays(e.date, -PAYMENT_LEAD),
        until: e.date,
        feature: loan ? ('loans' as const) : ('saving' as const),
        link: loan ? '/loans' : '/bills',
        action: tr('reminders.see'),
      };
    });
}

/**
 * A bank account whose newest statement row is older than `maxDays`, for `STATEMENT_SHOWS` days or until a newer
 * statement comes; that one, once old, shows again.
 */
export function statementReminders(
  accounts: { id: number; name: string; lastDate: string }[],
  day: string,
  maxDays: number,
): Reminder[] {
  return accounts.map((a) => {
    const from = addDays(a.lastDate, maxDays + 1);
    return {
      key: `statement:${a.id}:${a.lastDate}`,
      kind: 'statement' as const,
      text: tr('reminders.statement', { name: a.name, lastDate: dayText(a.lastDate, day) }),
      title: tr('reminders.statementTitle', { name: a.name }),
      note: tr('reminders.statementNote', { lastDate: dayText(a.lastDate, day) }),
      date: null,
      amount: null,
      from,
      until: addDays(from, STATEMENT_SHOWS - 1),
      feature: 'saving' as const,
      link: '/import',
      action: tr('reminders.uploadNew'),
    };
  });
}

/** Days before the end of a consent at a bank when its reminder shows. */
const CONSENT_LEAD = 7;
/** Days of failed fetches before they are worth a word. */
const FAILING_DAYS = 3;

/**
 * Connections with banks that need the person: the consent ends or has ended, or nothing came for days. Each stays
 * until it is mended.
 */
export function bankReminders(
  connections: {
    id: number;
    bank: string;
    validUntil: string;
    /** The day of the first failed fetch in a row. */
    failingSince: string | null;
    /** The bank no longer takes the consent, whatever its last day. */
    expired: boolean;
    automatic: boolean;
  }[],
  day: string,
): Reminder[] {
  return connections.flatMap((c) => {
    const row = {
      kind: 'bank' as const,
      date: null,
      amount: null,
      until: null,
      feature: 'saving' as const,
      link: '/import/bank',
      action: tr('reminders.renew'),
    };
    const { bank } = c;
    const ended = c.expired && c.failingSince ? c.failingSince : c.validUntil;
    if (c.expired || c.validUntil <= day)
      return {
        ...row,
        key: `bank:${c.id}:${ended}`,
        text: tr('reminders.consentEnded', { bank }),
        title: tr('reminders.consentTitle', { bank }),
        note: tr('reminders.consentEndedNote'),
        from: ended,
      };
    if (addDays(c.validUntil, -CONSENT_LEAD) <= day)
      return {
        ...row,
        key: `bank:${c.id}:${addDays(c.validUntil, -CONSENT_LEAD)}`,
        text: tr('reminders.consentEnds', { bank, end: dayText(c.validUntil, day) }),
        title: tr('reminders.consentTitle', { bank }),
        note: null,
        date: c.validUntil,
        from: addDays(c.validUntil, -CONSENT_LEAD),
      };
    if (!c.automatic || !c.failingSince) return [];
    return {
      ...row,
      key: `bank:${c.id}:${c.failingSince}`,
      text: tr('reminders.bankFails', { bank, since: dayText(c.failingSince, day) }),
      title: tr('reminders.bankFailsTitle', { bank }),
      note: tr('reminders.bankFailsNote', { since: dayText(c.failingSince, day) }),
      from: addDays(c.failingSince, FAILING_DAYS),
      action: tr('reminders.see'),
    };
  });
}

/**
 * Reminders the saving method of the home has room for: envelopes over their amount only with envelopes, regular
 * payments only while payments show. Loan installments and the rest stay.
 */
export function ofMethod(reminders: Reminder[], methods: { budget: Budget; bills: boolean }): Reminder[] {
  return reminders.filter(
    (r) =>
      (r.kind !== 'envelope' || methods.budget === 'envelopes') && (r.kind !== 'payment' || methods.bills),
  );
}

/** Envelopes spent above their plan in `day`'s month, until the month ends. */
export function envelopeReminders(
  envelopes: { id: number; name: string; left: number }[],
  day: string,
): Reminder[] {
  const month = day.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  return envelopes
    .filter((e) => e.left < 0)
    .map((e) => ({
      key: `envelope:${e.id}:${month}`,
      kind: 'envelope' as const,
      text: tr('reminders.envelopeOver', { name: e.name, left: zl(e.left) }),
      title: e.name,
      note: tr('reminders.tooMuchBy', { left: zl(e.left) }),
      date: null,
      amount: null,
      from: `${month}-01`,
      until: monthEnd(y!, m!),
      feature: 'saving' as const,
      link: '/envelopes',
      action: tr('reminders.topUp'),
    }));
}

/** Loans whose fixed interest period ends soon, so there is time to ask the bank for a new rate. */
export function rateReminders(
  loans: { id: number; name: string; fixedUntil: string }[],
  day: string,
): Reminder[] {
  return loans.map((l) => ({
    key: `rate:${l.id}:${l.fixedUntil}`,
    kind: 'rate' as const,
    text: tr('reminders.fixedRateEnds', { name: l.name, fixedUntil: dayText(l.fixedUntil, day) }),
    title: tr('reminders.fixedRateTitle', { name: l.name }),
    note: null,
    date: l.fixedUntil,
    amount: null,
    from: addDays(l.fixedUntil, -RATE_LEAD),
    until: l.fixedUntil,
    feature: 'loans' as const,
    link: `/loans/${l.id}`,
    action: tr('reminders.see'),
  }));
}

/** A term deposit near its last day, until the person says what happened to it. */
export function depositReminders(
  deposits: { id: number; bank: string; endOn: string; currency: string; atEnd: number }[],
  day: string,
): Reminder[] {
  return deposits.map((d) => ({
    key: `deposit:${d.id}:${d.endOn}`,
    kind: 'deposit' as const,
    text: tr(d.endOn < day ? 'reminders.depositEnded' : 'reminders.depositEnds', {
      bank: d.bank,
      endOn: dayText(d.endOn, day),
    }),
    title: tr('reminders.depositTitle', { bank: d.bank }),
    note: null,
    date: d.endOn,
    amount: d.currency === 'PLN' ? d.atEnd : null,
    from: addDays(d.endOn, -DEPOSIT_LEAD),
    until: null,
    feature: 'saving' as const,
    link: `/accounts/deposits/${d.id}`,
    action: tr('reminders.depositAction'),
  }));
}

/** A share whose daily close reached the price the person waits for, until closed. */
export function priceReminders(
  alerts: {
    id: number;
    instrumentId: number;
    name: string;
    direction: 'above' | 'below';
    price: number;
    currency: string | null;
    firedOn: string;
    firedClose: number;
  }[],
  day: string,
): Reminder[] {
  const text = (x: number, currency: string | null) =>
    `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(x)} ${!currency || currency === 'PLN' ? tr('reminders.currency') : currency}`;
  return alerts.map((a) => ({
    key: `price:${a.id}`,
    kind: 'price' as const,
    text: tr(a.direction === 'above' ? 'reminders.priceAbove' : 'reminders.priceBelow', {
      name: a.name,
      close: text(a.firedClose, a.currency),
      price: text(a.price, a.currency),
      on: dayText(a.firedOn, day),
    }),
    title: a.name,
    note: tr(a.direction === 'above' ? 'reminders.priceAboveNote' : 'reminders.priceBelowNote', {
      close: text(a.firedClose, a.currency),
      price: text(a.price, a.currency),
    }),
    date: null,
    amount: null,
    from: a.firedOn,
    until: null,
    feature: 'investing' as const,
    link: `/investments/assets/${a.instrumentId}`,
    action: tr('reminders.see'),
  }));
}

/** A reminder the person wrote, from its day until closed. */
export function ownReminder(r: { id: number; title: string; day: string }): Reminder {
  return {
    key: `own:${r.id}`,
    kind: 'own',
    text: r.title,
    title: r.title,
    note: null,
    date: r.day,
    amount: null,
    from: r.day,
    until: null,
    feature: null,
    link: null,
    action: null,
  };
}
