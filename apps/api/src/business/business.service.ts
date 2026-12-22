import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { findTransfers, normalizeText } from '../bank/engine.js';
import { BankService } from '../bank/bank.service.js';
import { detectTransfers } from '../bank/transfers.js';
import { Access, type Level, mayWrite, type Member, type Scope, seenTx, Writes } from '../common/access.js';
import { Db, type Queryable } from '../db/db.service.js';
import {
  coverage,
  type Due,
  leaseStatus,
  monthFlows,
  monthlyCosts,
  payoutHistory,
  safePayout,
  type Settings,
  settle,
  TAX_FORMS,
  VAT_KINDS,
  ZUS_KINDS,
} from './engine.js';
import { disclaimer, RULES } from './rules.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { sumMoney } from '../common/money.js';
import { date } from '../common/zod.js';
import { problem, tr, says } from '../i18n/texts.js';

const LUMP_RATES = [...new Set(Object.values(RULES).flatMap((r) => r.lumpRates))];

export const DayQuery = z.object({ day: date.optional() });

export const BusinessBody = z
  .object({
    name: z
      .string(says('common.giveName'))
      .trim()
      .min(1, says('common.giveName'))
      .max(60, says('business.max60')),
    accountId: z.number().int().positive().nullable().default(null),
    tax: z.enum(TAX_FORMS, says('business.pickTaxForm')),
    lumpRate: z.number().nullable().default(null),
    zus: z.enum(ZUS_KINDS, says('business.pickZus')),
    zusBase: z.number().positive(says('business.baseAboveZero')).max(1e6).nullable().default(null),
    sickness: z.boolean().default(true),
    vat: z.enum(VAT_KINDS, says('business.pickVat')),
  })
  .superRefine((b, ctx) => {
    if (b.tax === 'lump' && (b.lumpRate === null || !LUMP_RATES.includes(b.lumpRate))) {
      ctx.addIssue({ code: 'custom', path: ['lumpRate'], message: tr('business.pickLumpRate') });
    }
    if (b.zus === 'small_plus' && b.zusBase === null) {
      ctx.addIssue({ code: 'custom', path: ['zusBase'], message: tr('business.giveZusBase') });
    }
  })
  .transform((b) => ({
    ...b,
    lumpRate: b.tax === 'lump' ? b.lumpRate : null,
    zusBase: b.zus === 'small_plus' ? b.zusBase : null,
  }));
export type BusinessBody = z.infer<typeof BusinessBody>;

export const NewLease = z.object({
  name: z
    .string(says('common.giveName'))
    .trim()
    .min(1, says('common.giveName'))
    .max(60, says('business.max60')),
  lessor: z.string().trim().max(60, says('business.max60')).default(''),
  firstDue: date,
  months: z
    .number(says('business.giveInstallmentCount'))
    .int(says('business.installmentCountWhole'))
    .min(1, says('business.giveInstallmentCount'))
    .max(120, says('business.max120Installments')),
  installment: z
    .number(says('business.giveInstallment'))
    .positive(says('business.installmentAboveZero'))
    .max(1e7, says('common.amountTooLarge')),
  buyout: z
    .number()
    .min(0, says('business.buyoutNegative'))
    .max(1e8, says('common.amountTooLarge'))
    .default(0),
});
export type NewLease = z.infer<typeof NewLease>;

interface BusinessRow extends Settings {
  id: number;
  name: string;
  ownerId: number;
  owner: string;
  accountId: number | null;
}
interface LeaseRow {
  id: number;
  name: string;
  lessor: string;
  firstDue: string;
  months: number;
  installment: number;
  buyout: number;
}

const BUSINESS = `b.id, b.name, b.user_id AS "ownerId", u.name AS owner, b.account_id AS "accountId", b.tax,
  b.lump_rate AS "lumpRate", b.zus, b.zus_base AS "zusBase", b.sickness, b.vat`;

/** A payment of the coming weeks: a tax, ZUS or a lease installment. */
export interface Payment {
  kind: Due['kind'] | 'lease';
  date: string;
  amount: number;
  name: string;
  period: string | null;
}

@Injectable()
export class BusinessService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly bank: BankService,
  ) {}

  /** Businesses seen through their account, and the accounts the member may mark as a business's. */
  async list(m: Member) {
    const scope = await this.access.scope(m);
    const ids = scope.ids('business', 'balance');
    const [rows, accounts] = await Promise.all([
      this.db.query<BusinessRow & { account: string | null }>(
        `SELECT ${BUSINESS}, a.name AS account FROM businesses b JOIN users u ON u.id = b.user_id
         LEFT JOIN bank_accounts a ON a.id = b.account_id
         WHERE b.id = ANY($1::bigint[]) ORDER BY b.name, b.id`,
        [ids],
      ),
      this.db.query<{ id: number; name: string; businessId: number | null }>(
        `SELECT a.id, a.name, b.id AS "businessId" FROM bank_accounts a
         LEFT JOIN businesses b ON b.account_id = a.id
         WHERE a.id = ANY($1::bigint[]) AND NOT a.cash ORDER BY a.name, a.id`,
        [scope.ids('bank', 'write')],
      ),
    ]);
    return {
      businesses: rows.map((b) => this.view(scope, b)),
      accounts,
      lumpRates: LUMP_RATES,
      canAdd: mayWrite(m),
    };
  }

  /**
   * One business on `day`. With its account seen in full: the safe payout, the reserve, the payments of the
   * coming weeks and the leases. With its balance only: the balance and this month's payout to home.
   */
  async details(m: Member, id: number, day = today()) {
    const scope = await this.access.scope(m);
    scope.need('business', id, 'balance');
    const b = await this.db.first<BusinessRow>(
      `SELECT ${BUSINESS} FROM businesses b JOIN users u ON u.id = b.user_id WHERE b.id = $1`,
      [id],
    );
    const month = day.slice(0, 7);
    const account = b.accountId
      ? ((await this.bank.accounts(scope)).find((a) => a.id === b.accountId) ?? null)
      : null;
    const balance = account?.balance ?? null;
    const txs = b.accountId
      ? await this.transactions(b.accountId, scope.householdId, month, scope.member.id)
      : [];
    const flows = monthFlows(txs);
    const payout = flows.get(month)?.payouts ?? 0;
    const base = {
      business: this.view(scope, b),
      day,
      month,
      balance,
      balanceDate: account?.balanceDate ?? null,
      payout,
    };
    if (scope.level('business', id) !== 'full') return { ...base, full: null };

    const previous = shiftMonth(month, -1);
    const rules = RULES[Number(month.slice(0, 4))];
    const rulesBefore = RULES[Number(previous.slice(0, 4))];
    const list = [...flows.values()];
    const now = rules ? settle(rules, b, list, month) : null;
    const before = rulesBefore ? settle(rulesBefore, b, list, previous) : null;
    const paid = flows.get(month)?.paid ?? new Set();
    const taxes: Payment[] = [
      ...(before?.dues ?? []).filter(
        (d) =>
          d.date >= day &&
          !paid.has(d.kind) &&
          !now?.dues.some((n) => n.kind === d.kind && n.date === d.date),
      ),
      ...(now?.dues ?? []),
    ].map((d) => ({ kind: d.kind, date: d.date, amount: d.amount, name: '', period: d.period }));
    const until = monthRange(shiftMonth(month, 1)).to;
    const leases = await this.db.query<LeaseRow>(
      `SELECT id, name, lessor, first_due AS "firstDue", months, installment, buyout
       FROM leases WHERE business_id = $1 ORDER BY first_due, id`,
      [id],
    );
    const leaseViews = leases.map((l) => ({ ...l, ...leaseStatus(l, day) }));
    const installments: Payment[] = leaseViews.flatMap((l) =>
      l.dates
        .filter((d) => d > day && d <= until)
        .map((date) => ({ kind: 'lease' as const, date, amount: l.installment, name: l.name, period: null })),
    );
    const reserve = sumMoney(taxes.map((t) => t.amount));
    const zus = now ? sumMoney([now.social.total, now.health]) : 0;
    const costs = monthlyCosts(flows, month, zus);
    const safe = rules && balance !== null ? safePayout(balance, reserve, costs) : null;
    return {
      ...base,
      full: {
        rules: rules
          ? { year: rules.year, sources: rules.sources.map(({ rule, url }) => ({ rule, url })) }
          : null,
        disclaimer: disclaimer(),
        reserve,
        costs,
        buffer: safe?.buffer ?? null,
        safe: safe?.safe ?? null,
        social: now?.social ?? null,
        health: now?.health ?? null,
        payments: coverage([...taxes, ...installments], balance ?? 0),
        leases: leaseViews.map(({ dates: _dates, ...l }) => l),
        history: payoutHistory(flows, month, (y) => (b.vat === 'exempt' ? 0 : (RULES[y]?.vat ?? null))),
      },
    };
  }

  /** Leases of the businesses seen in full, for the loans list; they never count in the household's sums. */
  async leases(m: Member) {
    const scope = await this.access.scope(m);
    const rows = await this.db.query<LeaseRow & { businessId: number; business: string; owner: string }>(
      `SELECT l.id, l.name, l.lessor, l.first_due AS "firstDue", l.months, l.installment, l.buyout,
              b.id AS "businessId", b.name AS business, u.name AS owner
       FROM leases l JOIN businesses b ON b.id = l.business_id JOIN users u ON u.id = b.user_id
       WHERE b.id = ANY($1::bigint[]) ORDER BY l.first_due, l.id`,
      [scope.ids('business', 'full')],
    );
    const day = today();
    return rows.map((l) => {
      const { dates: _dates, ...status } = leaseStatus(l, day);
      return { ...l, ...status };
    });
  }

  @Writes()
  async create(m: Member, body: BusinessBody) {
    const scope = await this.access.scope(m);
    if (body.accountId !== null) scope.need('bank', body.accountId, 'write');
    return this.db.tx(async (q) => {
      const row = await this.write(q, null, m, body);
      await detectTransfers(q, m.householdId, true);
      return row;
    });
  }

  @Writes()
  async update(m: Member, id: number, body: BusinessBody) {
    const scope = await this.access.scope(m);
    scope.need('business', id, 'write');
    if (body.accountId !== null) scope.need('bank', body.accountId, 'write');
    return this.db.tx(async (q) => {
      const row = await this.write(q, id, m, body);
      await detectTransfers(q, m.householdId, true);
      return row;
    });
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('business', id, 'write');
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM businesses WHERE id = $1', [id]);
      await detectTransfers(q, m.householdId, true);
    });
  }

  @Writes()
  async addLease(m: Member, id: number, l: NewLease) {
    (await this.access.scope(m)).need('business', id, 'write');
    return this.db.one<{ id: number }>(
      `INSERT INTO leases (business_id, name, lessor, first_due, months, installment, buyout)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [id, l.name, l.lessor, l.firstDue, l.months, l.installment, l.buyout],
    );
  }

  @Writes()
  async removeLease(m: Member, id: number, leaseId: number): Promise<void> {
    (await this.access.scope(m)).need('business', id, 'write');
    const gone = await this.db.query('DELETE FROM leases WHERE id = $1 AND business_id = $2 RETURNING id', [
      leaseId,
      id,
    ]);
    if (!gone.length) throw new NotFoundException(problem('business.noLease'));
  }

  private view(scope: Scope, b: BusinessRow & { account?: string | null }) {
    const level = scope.level('business', b.id) as Level;
    return {
      id: b.id,
      name: b.name,
      ownerId: b.ownerId,
      owner: b.owner,
      accountId: b.accountId,
      account: b.account,
      tax: b.tax,
      lumpRate: b.lumpRate,
      zus: b.zus,
      zusBase: b.zusBase,
      sickness: b.sickness,
      vat: b.vat,
      level,
      canChange: scope.allows('business', b.id, 'write'),
    };
  }

  private async write(q: Queryable, id: number | null, m: Member, b: BusinessBody) {
    if (b.accountId !== null) {
      const [taken] = await q.query<{ id: number }>(
        'SELECT id FROM businesses WHERE account_id = $1 AND id IS DISTINCT FROM $2',
        [b.accountId, id],
      );
      if (taken) {
        throw new BadRequestException({
          message: tr('business.accountTakenPick'),
          fields: { accountId: tr('business.accountTaken') },
        });
      }
    }
    const values = [b.name, b.accountId, b.tax, b.lumpRate, b.zus, b.zusBase, b.sickness, b.vat];
    if (id === null) {
      return (
        await q.query<{ id: number }>(
          `INSERT INTO businesses (household_id, user_id, name, account_id, tax, lump_rate, zus, zus_base, sickness, vat)
         VALUES ($9, $10, $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [...values, m.householdId, m.id],
        )
      )[0];
    }
    await q.query(
      `UPDATE businesses SET name = $1, account_id = $2, tax = $3, lump_rate = $4, zus = $5, zus_base = $6,
         sickness = $7, vat = $8 WHERE id = $9`,
      [...values, id],
    );
    return { id };
  }

  /**
   * Transactions of a business account from the start of the year before `month`'s, enough for last
   * month's settlement and three months of costs. A payout goes to a home account of the household.
   */
  private async transactions(accountId: number, householdId: number, month: string, viewer: number) {
    const from = `${shiftMonth(`${Number(month.slice(0, 4)) - 1}-01`, -3)}-01`;
    const to = monthRange(month).to;
    const [rows, home] = await Promise.all([
      this.db.query<{
        id: number;
        accountId: number;
        date: string;
        amount: number;
        description: string;
        counterparty: string;
        counterAccount: string;
      }>(
        `SELECT id, account_id AS "accountId", date, amount, description, counterparty,
                coalesce((SELECT r.counter_account FROM bank_tx r WHERE r.id = t.id), '') AS "counterAccount"
         FROM ${seenTx('$4')} t WHERE account_id = $1 AND date BETWEEN $2 AND $3 ORDER BY date, id`,
        [accountId, from, to, viewer],
      ),
      this.db.query<{ id: number; number: string; owner: number | null }>(
        `SELECT a.id, a.number, a.user_id AS owner FROM bank_accounts a
         WHERE a.household_id = $1 AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.account_id = a.id)`,
        [householdId],
      ),
    ]);
    const inflows = await this.db.query<{
      id: number;
      accountId: number;
      date: string;
      amount: number;
      counterAccount: string;
    }>(
      `SELECT id, account_id AS "accountId", date, amount,
              coalesce((SELECT r.counter_account FROM bank_tx r WHERE r.id = t.id), '') AS "counterAccount"
       FROM ${seenTx('$4')} t WHERE account_id = ANY($1::bigint[]) AND amount > 0 AND date BETWEEN $2 AND $3`,
      [home.map((a) => a.id), from, to, viewer],
    );
    const own = rows.filter((r) => r.amount < 0);
    const payouts = findTransfers(
      [...own, ...inflows],
      [{ id: accountId, number: '', owner: null }, ...home],
    );
    return rows.map((r) => ({
      date: r.date,
      amount: r.amount,
      text: normalizeText(`${r.description} ${r.counterparty}`),
      payout: r.amount < 0 && payouts.has(r.id),
    }));
  }
}
