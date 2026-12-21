import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { normalizeText, suggestPattern } from '../bank/engine.js';
import { BankService } from '../bank/bank.service.js';
import {
  Access,
  hiddenFrom,
  mayWrite,
  type Member,
  originHidden,
  seesCategory,
  personalRow,
  type Scope,
  seenTx,
  seesHomeBills,
  Writes,
} from '../common/access.js';
import { addDays, daysBetween, monthRange, today } from '../common/dates.js';
import { grosze, sumMoney } from '../common/money.js';
import { date, month } from '../common/zod.js';
import { Db } from '../db/db.service.js';
import { LayoutService } from '../layout/layout.service.js';
import { LoansService } from '../loans/loans.service.js';
import {
  assign,
  type Bill,
  billState,
  claims,
  CYCLES,
  detect,
  everyday,
  forecast,
  monthly,
  occurrences,
  type Tx,
  yearly,
} from './engine.js';
import { problem, tr } from '../i18n/texts.js';

export const BillsQuery = z.object({ day: date.optional() });

export const NewBill = z.object({
  name: z
    .string({ error: tr('common.giveName') })
    .trim()
    .min(1, tr('common.giveName'))
    .max(60, tr('bills.max60')),
  kind: z.enum(['payment', 'income'], { error: tr('bills.pickKind') }).default('payment'),
  amount: z
    .number({ error: tr('common.giveAmount') })
    .positive(tr('bills.amountAboveZero'))
    .max(1e9, tr('common.amountTooLarge')),
  cycle: z.enum(CYCLES, { error: tr('bills.pickHowOften') }),
  anchor: date,
  accountId: z.number().int().positive().nullable().default(null),
  categoryId: z.number().int().positive().nullable().default(null),
  pattern: z.string().trim().max(60, tr('bills.max60')).default(''),
  status: z.enum(['active', 'rejected']).default('active'),
  /** Its amount changes every time, so `amount` is the usual one. */
  varies: z.boolean().default(false),
  /** Transactions an accepted proposal was found from; whoever does not see them does not see the payment. */
  txIds: z.array(z.number().int().positive()).max(1000).default([]),
});
export type NewBill = z.infer<typeof NewBill>;
export const BillPatch = NewBill.pick({
  name: true,
  amount: true,
  anchor: true,
  cycle: true,
  varies: true,
}).partial();
export type BillPatch = z.infer<typeof BillPatch>;
/** The real amount of a month, typed before the statement comes; null takes it back. */
export const Actual = z.object({ month, amount: NewBill.shape.amount.nullable() });
export type Actual = z.infer<typeof Actual>;

/** Average of the last three charges; null without any. */
const averageOf = (charges: Tx[]) => {
  const last = charges.slice(-3).map((t) => Math.abs(t.amount));
  return last.length ? sumMoney([sumMoney(last) / last.length]) : null;
};

/** Days the usual everyday spending is taken from. */
const EVERYDAY_DAYS = 90;
/** Enough history for three yearly charges. */
const HISTORY_DAYS = 3 * 366 + 31;
/** Enough for the last charge of a yearly payment. */
const PRICE_DAYS = 400;

interface BillRow extends Bill {
  status: 'active' | 'rejected';
  name: string;
  categoryId: number | null;
}

/** A payment of one month, in grosze of zloty. */
export interface Payment {
  id: string;
  billId: number | null;
  loanId: number | null;
  name: string;
  month: string;
  /** The day it was charged, or is due. */
  date: string;
  amount: number;
  /** What a changing payment usually costs. */
  usual: number | null;
  /** The amount is a guess until a charge or a person says otherwise. */
  estimated: boolean;
  paid: boolean;
  varies: boolean;
}

export type EventKind = 'payment' | 'income' | 'price' | 'loan';

export interface CalendarEvent {
  date: string;
  kind: EventKind;
  name: string;
  amount: number;
  account: string | null;
  accountId: number | null;
  billId: number | null;
  loanId: number | null;
  estimated: boolean;
  previous: number | null;
  principal: number | null;
  interest: number | null;
}

@Injectable()
export class BillsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly loans: LoansService,
    private readonly bank: BankService,
    private readonly layout: LayoutService,
  ) {}

  /** What is due in the next 30 days from tomorrow, for reminders: the calendar without proposals and forecasts. */
  async coming(scope: Scope, day: string): Promise<CalendarEvent[]> {
    return (await this.calendar(scope, day)).events;
  }

  /** The same in zloty, for sums; without what is in a currency that has no rate. */
  async comingInPln(scope: Scope, day: string): Promise<CalendarEvent[]> {
    const { events, account } = await this.calendar(scope, day);
    return events.flatMap((e) => {
      const rate = e.accountId === null ? 1 : (account.get(e.accountId)?.rate ?? null);
      return rate === null ? [] : [{ ...e, amount: sumMoney([e.amount * rate]) }];
    });
  }

  /**
   * Regular payments and incomes with the next 30 days from tomorrow, and what they were counted from.
   * Bills of an account need it in full; bills without an account are the household's.
   */
  private async calendar(scope: Scope, day: string) {
    const m = scope.member;
    const ids = scope.home();
    const from = addDays(day, 1);
    const to = addDays(day, 30);
    const [rows, txRows, accounts, categoryRows, layout] = await Promise.all([
      this.db.query<BillRow>(
        `SELECT id, account_id AS "accountId", category_id AS "categoryId", status, kind, name, pattern,
                amount, cycle, anchor, varies
         FROM bills b WHERE household_id = $1
           AND (account_id IS NULL AND ${seesHomeBills(m)} OR account_id = ANY($2::bigint[]))
           AND NOT ${originHidden('b', '$3')}
         ORDER BY name, id`,
        [scope.householdId, ids, scope.member.id],
      ),
      this.db.query<{
        id: number;
        accountId: number;
        date: string;
        amount: number;
        description: string;
        counterparty: string;
        categoryId: number | null;
      }>(
        `SELECT t.id, t.account_id AS "accountId", t.date, t.amount, t.description, t.counterparty,
                t.category_id AS "categoryId"
         FROM ${seenTx('$4')} t WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer
           AND NOT ${personalRow('t')} AND t.date BETWEEN $2 AND $3`,
        [ids, addDays(day, -HISTORY_DAYS), to, scope.member.id],
      ),
      this.db.query<{ id: number; name: string; end: string | null; rate: number | null }>(
        `SELECT a.id, a.name, e.end, fx_rate(a.currency, current_date) AS rate FROM bank_accounts a
         LEFT JOIN (SELECT t.account_id, max(t.date) AS end FROM ${seenTx('$2')} t
                    WHERE t.account_id = ANY($1::bigint[]) GROUP BY 1) e ON e.account_id = a.id
         WHERE a.id = ANY($1::bigint[])`,
        [ids, scope.member.id],
      ),
      this.db.query<{ id: number; name: string; key: string | null }>(
        'SELECT id, name, key FROM categories WHERE household_id = $1',
        [scope.householdId],
      ),
      this.layout.get(m),
    ]);
    const txs: Tx[] = txRows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      amount: t.amount,
      text: normalizeText(`${t.description} ${t.counterparty}`),
      key: suggestPattern(t.description, t.counterparty),
      label: t.counterparty || t.description,
      categoryId: t.categoryId,
    }));
    const installments = await this.loans.installments(scope, addDays(day, -HISTORY_DAYS), to, txs);
    const account = new Map(accounts.map((a) => [a.id, a]));
    const categories = new Map(categoryRows.map((c) => [c.id, c.name]));
    const keys = new Map(categoryRows.map((c) => [c.id, c.key]));

    const active = rows.filter((b) => b.status === 'active');
    const charges = assign(active, txs);
    const bills = active.map((b) => {
      const s = billState(
        b,
        charges.get(b.id)!,
        day,
        to,
        b.accountId ? (account.get(b.accountId)?.end ?? null) : null,
      );
      return {
        id: b.id,
        name: b.name,
        kind: b.kind,
        cycle: b.cycle,
        pattern: b.pattern,
        varies: b.varies ?? false,
        anchor: b.anchor,
        /** The usual amount of a changing payment, or the one set for a steady one. */
        set: b.amount,
        /** Average of the last three charges, to compare with what is set. */
        average: averageOf(charges.get(b.id)!),
        amount: s.amount,
        estimated: s.estimated,
        previous: s.previous,
        next: s.next,
        due: s.due,
        lastCharge: s.lastCharge,
        missed: s.missed,
        monthly: monthly(s.amount, b.cycle),
        yearly: yearly(s.amount, b.cycle),
        accountId: b.accountId,
        account: b.accountId ? (account.get(b.accountId)?.name ?? null) : null,
        categoryId: b.categoryId,
        category: b.categoryId ? (categories.get(b.categoryId) ?? null) : null,
      };
    });

    const events: CalendarEvent[] = [];
    for (const b of bills) {
      for (const date of b.due) {
        events.push({
          date,
          kind: b.kind === 'income' ? 'income' : b.previous !== null && date === b.next ? 'price' : 'payment',
          name: b.name,
          amount: b.amount,
          account: b.account,
          accountId: b.accountId,
          billId: b.id,
          loanId: null,
          estimated: b.estimated,
          previous: date === b.next ? b.previous : null,
          principal: null,
          interest: null,
        });
      }
    }
    // Installments stand in the calendar while the person has debts on; matched ones never look like a bill.
    const debts = layout.features.loans.on;
    for (const i of debts ? installments : []) {
      if (i.date < from || i.txId !== null) continue;
      events.push({
        date: i.date,
        kind: 'loan',
        name: i.name,
        amount: i.payment,
        account: i.bank || null,
        accountId: null,
        billId: null,
        loanId: i.loanId,
        estimated: false,
        previous: null,
        principal: i.principal,
        interest: i.interest,
      });
    }
    events.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    return { from, to, rows, txs, installments, account, categories, keys, charges, bills, events };
  }

  /**
   * Payments and loan installments of the months `first` to `last`, in grosze of zloty: with the real amount once one is
   * charged or typed, with the usual one until then. `claimed`: transactions that paid them, which count nowhere else.
   */
  async payments(scope: Scope, first: string, last: string, day = today()) {
    const m = scope.member;
    const ids = scope.home();
    const [from, to] = [monthRange(first).from, monthRange(last).to];
    // Enough before the first month to know the usual amount of a yearly payment.
    const since = addDays(from, -PRICE_DAYS);
    const [bills, actuals, layout] = await Promise.all([
      this.db.query<BillRow>(
        `SELECT id, account_id AS "accountId", category_id AS "categoryId", status, kind, name, pattern,
                amount, cycle, anchor, varies
         FROM bills b WHERE household_id = $1 AND status = 'active' AND kind = 'payment'
           AND (account_id IS NULL AND ${seesHomeBills(m)} OR account_id = ANY($2::bigint[]))
           AND NOT ${originHidden('b', '$3')} ORDER BY name, id`,
        [scope.householdId, ids, m.id],
      ),
      this.db.query<{ billId: number; month: string; amount: number }>(
        `SELECT a.bill_id AS "billId", to_char(a.month, 'YYYY-MM') AS month, a.amount
         FROM bill_actuals a JOIN bills b ON b.id = a.bill_id WHERE b.household_id = $1`,
        [scope.householdId],
      ),
      this.layout.get(m),
    ]);
    const loans = scope.ids('loan', 'balance').length > 0;
    if (!bills.length && !loans) return { items: [], claimed: [] };
    const [rows, accounts] = await Promise.all([
      this.db.query<{
        id: number;
        accountId: number;
        date: string;
        amount: number;
        description: string;
        counterparty: string;
        categoryId: number | null;
      }>(
        `SELECT t.id, t.account_id AS "accountId", t.date, t.amount, t.description, t.counterparty,
                t.category_id AS "categoryId"
         FROM ${seenTx('$4')} t WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0
           AND NOT ${personalRow('t')} AND t.date BETWEEN $2 AND $3`,
        [ids, since, to, m.id],
      ),
      this.db.query<{ id: number; end: string | null; rate: number | null }>(
        `SELECT a.id, e.end, fx_rate(a.currency, current_date) AS rate FROM bank_accounts a
         LEFT JOIN (SELECT t.account_id, max(t.date) AS end FROM bank_tx t
                    WHERE t.account_id = ANY($1::bigint[]) GROUP BY 1) e ON e.account_id = a.id
         WHERE a.id = ANY($1::bigint[])`,
        [ids],
      ),
    ]);
    const txs: Tx[] = rows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      amount: t.amount,
      text: normalizeText(`${t.description} ${t.counterparty}`),
      key: suggestPattern(t.description, t.counterparty),
      label: t.counterparty || t.description,
      categoryId: t.categoryId,
    }));
    const installments = loans
      ? await this.loans.installments(scope, addDays(from, -31), addDays(to, 31), txs)
      : [];
    const paidLoans = new Set(installments.flatMap((i) => (i.txId === null ? [] : [i.txId])));
    const account = new Map(accounts.map((a) => [a.id, a]));
    const pln = (amount: number, accountId: number | null) =>
      grosze(Math.abs(amount) * (accountId === null ? 1 : (account.get(accountId)?.rate ?? 0)));

    const items: Payment[] = [];
    const claimed = new Set<number>(paidLoans);
    const charges = assign(
      bills,
      txs.filter((t) => !paidLoans.has(t.id)),
    );
    for (const b of bills) {
      const own = charges.get(b.id)!;
      for (const c of own) claimed.add(c.id);
      const state = billState(b, own, day, day, null);
      const end = b.accountId ? (account.get(b.accountId)?.end ?? null) : null;
      for (const o of occurrences(b, own, from, to, end)) {
        const month = o.date.slice(0, 7);
        const typed = actuals.find((a) => a.billId === b.id && a.month === month);
        const usual = pln(state.amount, b.accountId);
        items.push({
          id: `bill:${b.id}:${o.date}`,
          billId: b.id,
          loanId: null,
          name: b.name,
          month,
          date: o.date,
          amount: o.charge
            ? pln(o.charge.amount, o.charge.accountId)
            : typed
              ? pln(typed.amount, b.accountId)
              : usual,
          usual: b.varies ? usual : null,
          estimated: !o.charge && !typed && state.estimated,
          paid: !!o.charge,
          varies: b.varies ?? false,
        });
      }
    }
    const byId = new Map(txs.map((t) => [t.id, t]));
    for (const i of installments) {
      const charge = i.txId === null ? undefined : byId.get(i.txId);
      const date = charge?.date ?? i.date;
      if (date < from || date > to || (!charge && !layout.features.loans.on)) continue;
      items.push({
        id: `loan:${i.loanId}:${i.date}`,
        billId: null,
        loanId: i.loanId,
        name: i.name,
        month: date.slice(0, 7),
        date,
        amount: charge ? pln(charge.amount, charge.accountId) : grosze(i.payment),
        usual: null,
        estimated: false,
        paid: !!charge,
        varies: false,
      });
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    return { items, claimed: [...claimed] };
  }

  /** The calendar with proposals from transactions, warnings, totals and the money left day by day. */
  async overview(m: Member, day = today()) {
    const scope = await this.access.scope(m);
    const calendar = await this.calendar(scope, day);
    const { from, to, rows, txs, installments, account, categories, keys, charges, bills, events } = calendar;

    const proposals = detect(txs, new Set(installments.flatMap((i) => (i.txId === null ? [] : [i.txId]))))
      .filter((s) => {
        const t = txs.find((x) => x.id === s.charges.at(-1)!.id)!;
        return (
          !rows.some((b) => claims(b, t)) &&
          !everyday(t, s.categoryId === null ? null : (keys.get(s.categoryId) ?? null))
        );
      })
      .map((s) => ({
        name: s.name,
        kind: s.kind,
        amount: s.amount,
        estimated: s.estimated,
        previous: s.previous,
        cycle: s.cycle,
        anchor: s.last,
        next: s.next,
        pattern: s.pattern,
        accountId: s.accountId,
        account: account.get(s.accountId)?.name ?? null,
        categoryId: s.categoryId,
        category: s.categoryId ? (categories.get(s.categoryId) ?? null) : null,
        txIds: s.charges.map((c) => c.id),
        charges: s.charges.slice(-3).map((c) => ({ date: c.date, amount: c.amount })),
      }));

    const claimed = new Set([
      ...[...charges.values()].flat().map((t) => t.id),
      ...installments.flatMap((i) => (i.txId === null ? [] : [i.txId])),
    ]);
    const payments = bills.filter((b) => b.kind === 'payment');
    const outgoing = events.filter((e) => e.kind !== 'income');
    return {
      day,
      from,
      to,
      bills,
      proposals,
      events,
      warnings: {
        prices: payments
          .filter((b) => b.previous !== null)
          .map((b) => ({ billId: b.id, name: b.name, previous: b.previous, amount: b.amount, next: b.next })),
      },
      totals: {
        payments: payments.length,
        monthly: sumMoney(payments.map((b) => b.monthly)),
        yearly: sumMoney(payments.map((b) => b.yearly)),
        upcoming: { count: outgoing.length, amount: sumMoney(outgoing.map((e) => e.amount)) },
        incoming: sumMoney(events.filter((e) => e.kind === 'income').map((e) => e.amount)),
      },
      balance: await this.balance(
        scope,
        day,
        events,
        txs.filter((t) => !claimed.has(t.id)),
      ),
      canChange: mayWrite(m),
    };
  }

  /**
   * Money on the household accounts over the next 30 days: with the known payments and incomes, and also with
   * the usual everyday spending of the last 90 days. null when no balance is known.
   */
  private async balance(scope: Scope, day: string, events: CalendarEvent[], other: Tx[]) {
    const accounts = (await this.bank.accounts(scope)).filter((a) => a.level === 'full' && !a.business);
    const known = accounts.filter((a) => a.balance !== null && a.rate);
    if (!known.length) return null;
    const rate = new Map(known.map((a) => [a.id, a.rate!]));
    const since = addDays(day, -EVERYDAY_DAYS);
    const spent = other.filter((t) => t.amount < 0 && t.date > since && t.date <= day);
    const first = other.reduce((min, t) => (t.date < min ? t.date : min), day);
    const span = Math.min(EVERYDAY_DAYS, daysBetween(first, day) + 1);
    const everyday =
      Math.round((spent.reduce((s, t) => s - t.amount * (rate.get(t.accountId) ?? 0), 0) / span) * 100) / 100;
    const start = Math.round(known.reduce((s, a) => s + a.balance! * a.rate!, 0) * 100) / 100;
    return {
      start,
      everyday,
      skipped: accounts.length - known.length,
      days: forecast(
        start,
        everyday,
        addDays(day, 1),
        30,
        events.map((e) => ({
          date: e.date,
          amount:
            (e.kind === 'income' ? 1 : -1) *
            e.amount *
            (e.accountId === null ? 1 : (rate.get(e.accountId) ?? 0)),
        })),
      ),
    };
  }

  /** A bill added by hand, an accepted proposal or a rejected one, which is then not proposed again. */
  @Writes()
  async create(m: Member, b: NewBill) {
    const scope = await this.access.scope(m);
    if (b.accountId !== null) scope.need('bank', b.accountId, 'full');
    if (b.categoryId !== null) {
      const [c] = await this.db.query(
        `SELECT 1 FROM categories WHERE id = $1 AND household_id = $2 AND ${seesCategory('id', '$3')}`,
        [b.categoryId, m.householdId, m.id],
      );
      if (!c) throw new NotFoundException(problem('common.noCategory'));
    }
    const txIds = [...new Set(b.txIds)];
    const [found] = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM bank_tx t
       WHERE t.id = ANY($1::bigint[]) AND t.account_id = ANY($2::bigint[]) AND NOT ${hiddenFrom('t.id', '$3')}`,
      [txIds, scope.whole.ids('bank'), m.id],
    );
    if (found!.n !== txIds.length) throw new NotFoundException(problem('bank.noTransaction'));
    const pattern = normalizeText(b.pattern || b.name);
    if (!pattern) {
      throw new BadRequestException({
        message: tr('bills.givePatternDot'),
        fields: { pattern: tr('bills.givePattern') },
      });
    }
    return this.db.one<{ id: number }>(
      `INSERT INTO bills (household_id, account_id, category_id, status, kind, name, pattern, amount, cycle, anchor, tx_ids, varies)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        m.householdId,
        b.accountId,
        b.categoryId,
        b.status,
        b.kind,
        b.name,
        pattern,
        b.amount,
        b.cycle,
        b.anchor,
        txIds,
        b.varies,
      ],
    );
  }

  /** Its name, amount and days; a change of what it is, or of its account, is another payment. */
  @Writes()
  async update(m: Member, id: number, p: BillPatch): Promise<void> {
    await this.own(m, id);
    await this.db.query(
      `UPDATE bills SET name = coalesce($2, name), amount = coalesce($3, amount), anchor = coalesce($4::date, anchor),
              cycle = coalesce($5, cycle), varies = coalesce($6, varies) WHERE id = $1`,
      [id, p.name ?? null, p.amount ?? null, p.anchor ?? null, p.cycle ?? null, p.varies ?? null],
    );
  }

  @Writes()
  async actual(m: Member, id: number, a: Actual): Promise<void> {
    await this.own(m, id);
    if (a.amount === null)
      await this.db.query('DELETE FROM bill_actuals WHERE bill_id = $1 AND month = $2::date', [
        id,
        `${a.month}-01`,
      ]);
    else
      await this.db.query(
        `INSERT INTO bill_actuals (bill_id, month, amount) VALUES ($1, $2::date, $3)
         ON CONFLICT (bill_id, month) DO UPDATE SET amount = excluded.amount`,
        [id, `${a.month}-01`, a.amount],
      );
  }

  /** The payment must be one the member sees and may change. */
  private async own(m: Member, id: number) {
    const scope = await this.access.scope(m);
    const [row] = await this.db.query(
      `SELECT 1 FROM bills b WHERE id = $1 AND household_id = $2 AND NOT ${originHidden('b', '$4')}
         AND (account_id IS NULL OR account_id = ANY($3::bigint[]))`,
      [id, m.householdId, scope.whole.ids('bank'), m.id],
    );
    if (!row) throw new NotFoundException(problem('bills.noPayment'));
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    const scope = await this.access.scope(m);
    const gone = await this.db.query(
      `DELETE FROM bills b WHERE id = $1 AND household_id = $2 AND NOT ${originHidden('b', '$4')}
         AND (account_id IS NULL OR account_id = ANY($3::bigint[])) RETURNING id`,
      [id, m.householdId, scope.whole.ids('bank'), m.id],
    );
    if (!gone.length) throw new NotFoundException(problem('bills.noPayment'));
  }
}
