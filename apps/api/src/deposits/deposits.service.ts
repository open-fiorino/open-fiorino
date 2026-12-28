import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Level, type Member, type Scope, seenTx, Writes } from '../common/access.js';
import { addDays, today } from '../common/dates.js';
import { round2 } from '../common/money.js';
import { date } from '../common/zod.js';
import { chooseTransfer, endTransfers } from '../bank/transfers.js';
import { Db, type Queryable } from '../db/db.service.js';
import { problem, says, tr } from '../i18n/texts.js';
import { PriceSync } from '../prices/price-sync.service.js';
import {
  brokenOffer,
  CAPITALIZATIONS,
  type Capitalization,
  type DepositTerms,
  lastDay,
  type Outcome,
  OUTCOMES,
  outlook,
  type Rates,
  valueOn,
  waiting,
  worthIn,
} from './engine.js';

export const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK'] as const;
/** Days around the first or the end day a transfer is looked for. */
const NEAR_DAYS = 5;

const id = z.number().int().positive();
const optionalId = id.nullish().transform((v) => v ?? null);
const rate = z
  .number(says('deposits.giveRate'))
  .min(0, says('deposits.rateRange'))
  .max(100, says('deposits.rateRange'));
const months = z
  .number(says('deposits.giveLength'))
  .int(says('deposits.giveLength'))
  .min(1, says('deposits.giveLength'))
  .max(600, says('deposits.giveLength'))
  .nullish()
  .transform((v) => v ?? null);
const endOn = date.nullish().transform((v) => v ?? null);
const capitalization = z.enum(CAPITALIZATIONS, says('deposits.pickCapitalization'));

/** The length in months or the last day; the last day wins. */
const length = <T extends { months: number | null; endOn: string | null }>(
  b: T,
  startOn: string,
  ctx: z.RefinementCtx,
) => {
  if (b.endOn === null && b.months === null)
    ctx.addIssue({ code: 'custom', path: ['months'], message: tr('deposits.giveLength') });
  else if (b.endOn !== null && b.endOn < startOn)
    ctx.addIssue({ code: 'custom', path: ['endOn'], message: tr('deposits.endAfterStart') });
};
const endOf = (b: { months: number | null; endOn: string | null }, startOn: string) =>
  b.endOn ?? lastDay(startOn, b.months!);

const Terms = z.object({
  currency: z.enum(CURRENCIES, says('deposits.pickCurrency')).default('PLN'),
  amount: z
    .number(says('common.giveAmount'))
    .positive(says('deposits.amountPositive'))
    .max(1e9, says('common.amountTooLarge')),
  rate,
  startOn: date,
  months,
  endOn,
  capitalization,
});

export const DepositBody = Terms.extend({
  bank: z.string(says('deposits.giveBank')).trim().min(1, says('deposits.giveBank')).max(60),
  /** A person of the household, or `shared` for the whole household. */
  owner: z.union([id, z.literal('shared')], says('deposits.pickOwner')),
  /** The transfer from a bank account that opened it. */
  startTxId: optionalId,
})
  .superRefine((b, ctx) => length(b, b.startOn, ctx))
  .transform((b) => ({ ...b, endOn: endOf(b, b.startOn) }));
export type DepositBody = z.infer<typeof DepositBody>;

export const OutlookQuery = z
  .object({
    amount: z.coerce.number(says('common.giveAmount')).positive(says('deposits.amountPositive')).max(1e9),
    rate: z.coerce.number(says('deposits.giveRate')).min(0).max(100),
    startOn: date,
    months: z.coerce
      .number()
      .int()
      .min(1)
      .max(600)
      .nullish()
      .transform((v) => v ?? null),
    endOn,
    capitalization,
  })
  .superRefine((b, ctx) => length(b, b.startOn, ctx))
  .transform((b) => ({ ...b, endOn: endOf(b, b.startOn) }));
export type OutlookQuery = z.infer<typeof OutlookQuery>;

export const TransfersQuery = z.object({
  amount: z.coerce.number(says('common.giveAmount')).positive().max(1e9),
  date,
  /** `out`: money sent to a deposit; `in`: money that came back. */
  way: z.enum(['out', 'in']),
  currency: z.enum(CURRENCIES).default('PLN'),
});
export type TransfersQuery = z.infer<typeof TransfersQuery>;

export const EndBody = z
  .object({
    outcome: z.enum(OUTCOMES, says('deposits.pickOutcome')),
    /** The day the money came back or the new deposit began. */
    closedOn: date,
    received: z
      .number(says('common.giveAmount'))
      .min(0, says('deposits.amountPositive'))
      .max(1e9, says('common.amountTooLarge')),
    endTxId: optionalId,
    /** The new terms of a renewed deposit. */
    renewal: z.object({ rate, months, endOn, capitalization }).nullish(),
  })
  .superRefine((b, ctx) => {
    if (b.outcome !== 'renewed') return;
    if (!b.renewal) ctx.addIssue({ code: 'custom', path: ['renewal'], message: tr('deposits.giveNewTerms') });
    else if (b.received <= 0)
      ctx.addIssue({ code: 'custom', path: ['received'], message: tr('deposits.amountPositive') });
    else length(b.renewal, b.closedOn, ctx);
  });
export type EndBody = z.infer<typeof EndBody>;

interface Row extends DepositTerms {
  id: number;
  bank: string;
  currency: string;
  owner: number | null;
  ownerName: string | null;
  outcome: Outcome | null;
  received: number | null;
  renewedFrom: number | null;
  renewedTo: number | null;
  startTxId: number | null;
  endTxId: number | null;
}

/** A transfer of a bank account that may be the start or the end of a deposit. */
export interface TransferRow {
  id: number;
  date: string;
  amount: number;
  accountId: number;
  accountName: string;
  description: string;
}

const ROW = `d.id, d.bank, d.currency, d.user_id AS owner, u.name AS "ownerName", d.amount::float8 AS amount,
  d.rate::float8 AS rate, d.start_on AS "startOn", d.end_on AS "endOn", d.capitalization, d.outcome,
  d.closed_on AS "closedOn", d.received::float8 AS received, d.renewed_from AS "renewedFrom",
  (SELECT n.id FROM deposits n WHERE n.renewed_from = d.id ORDER BY n.id LIMIT 1) AS "renewedTo",
  d.start_tx_id AS "startTxId", d.end_tx_id AS "endTxId"`;

/** Term deposits at banks: their value on a day after tax, seen like accounts. */
@Injectable()
export class DepositsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly sync: PriceSync,
  ) {}

  /** What a deposit gives at its end, before it is saved. */
  outlook(q: OutlookQuery) {
    return outlook({ ...q, closedOn: null });
  }

  /** Every deposit the person sees, open ones first; one seen only by its value shows no more than that. */
  async list(m: Member, day = today()) {
    const scope = await this.access.scope(m);
    const rows = await this.rows(scope.ids('deposit', 'balance'));
    const rates = await this.rates(rows, [day]);
    const transfers = await this.transfers(scope, rows);
    const deposits = rows
      .map((r) => this.view(scope, r, rates, day, transfers))
      .toSorted(
        (a, b) =>
          Number(a.status === 'closed') - Number(b.status === 'closed') ||
          (a.endOn ?? '').localeCompare(b.endOn ?? '') ||
          a.id - b.id,
      );
    const { value, unrated } = worthIn(rows, rates, day);
    return { deposits, total: value, unrated: unrated.length };
  }

  /** One deposit in full. */
  async details(m: Member, depositId: number, day = today()) {
    const scope = await this.access.scope(m);
    scope.need('deposit', depositId, 'full');
    const rows = await this.rows([depositId]);
    if (!rows[0]) throw new NotFoundException(problem('common.noDeposit'));
    const [rates, transfers] = await Promise.all([this.rates(rows, [day]), this.transfers(scope, rows)]);
    return this.view(scope, rows[0], rates, day, transfers);
  }

  /** The sum in zloty of the given deposits at the end of each day, as the list counts it. */
  async worth(ids: number[], days: string[]): Promise<number[]> {
    const rows = await this.rows(ids);
    const rates = await this.rates(rows, days);
    return days.map((d) => worthIn(rows, rates, d).value);
  }

  /** Ids of the deposits the person sees in full, for the sums of wealth. */
  async counted(ids: number[]): Promise<(DepositTerms & { id: number; currency: string })[]> {
    return ids.length ? this.rows(ids) : [];
  }

  /** Transfers of accounts the person may change that look like the start or the end of a deposit, the closest first. */
  async matches(m: Member, q: TransfersQuery): Promise<TransferRow[]> {
    const scope = await this.access.scope(m);
    const accounts = scope.whole.ids('bank', 'write');
    const signed = q.way === 'out' ? -q.amount : q.amount;
    return this.db.query<TransferRow>(
      `SELECT t.id, t.date, t.amount::float8 AS amount, t.account_id AS "accountId", a.name AS "accountName",
              t.description
       FROM ${seenTx('$1')} t JOIN bank_accounts a ON a.id = t.account_id
       WHERE t.account_id = ANY($2::bigint[]) AND t.source <> 'personal' AND a.currency = $6
         AND t.amount = $3 AND t.date BETWEEN $4::date AND $5::date
         AND (NOT t.transfer OR (t.transfer_account_id IS NULL AND t.transfer_tx_id IS NULL))
         AND NOT EXISTS (SELECT 1 FROM deposits d WHERE d.start_tx_id = t.id OR d.end_tx_id = t.id)
       ORDER BY abs(t.date - $7::date), t.id LIMIT 5`,
      [m.id, accounts, signed, addDays(q.date, -NEAR_DAYS), addDays(q.date, NEAR_DAYS), q.currency, q.date],
    );
  }

  @Writes()
  async create(m: Member, b: DepositBody): Promise<{ id: number }> {
    const owner = await this.owner(m, b.owner);
    const made = await this.db.tx(async (q) => {
      const [row] = await q.query<{ id: number }>(
        `INSERT INTO deposits (household_id, user_id, bank, currency, amount, rate, start_on, end_on, capitalization)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [m.householdId, owner, b.bank, b.currency, b.amount, b.rate, b.startOn, b.endOn, b.capitalization],
      );
      await this.link(q, m, row!.id, 'start', b.startTxId);
      return { id: row!.id };
    });
    this.fetchRates(b.currency, b.startOn);
    return made;
  }

  @Writes()
  async update(m: Member, depositId: number, b: DepositBody): Promise<void> {
    (await this.access.scope({ ...m, whose: null })).need('deposit', depositId, 'write');
    const owner = await this.owner(m, b.owner);
    await this.db.tx(async (q) => {
      const [row] = await q.query<{ closedOn: string | null }>(
        `UPDATE deposits SET user_id = $2, bank = $3, currency = $4, amount = $5, rate = $6, start_on = $7, end_on = $8,
           capitalization = $9 WHERE id = $1 RETURNING closed_on AS "closedOn"`,
        [depositId, owner, b.bank, b.currency, b.amount, b.rate, b.startOn, b.endOn, b.capitalization],
      );
      if (row!.closedOn !== null && row!.closedOn <= b.startOn)
        throw new BadRequestException(problem('deposits.closedAfterStart'));
      await this.link(q, m, depositId, 'start', b.startTxId);
    });
    this.fetchRates(b.currency, b.startOn);
  }

  @Writes()
  async remove(m: Member, depositId: number): Promise<void> {
    (await this.access.scope({ ...m, whose: null })).need('deposit', depositId, 'write');
    await this.db.tx(async (q) => {
      await this.link(q, m, depositId, 'start', null);
      await this.link(q, m, depositId, 'end', null);
      await q.query('DELETE FROM deposits WHERE id = $1', [depositId]);
    });
  }

  /**
   * The person says what happened at the end: paid out, renewed on new terms (a new deposit of the amount received
   * begins that day) or broken early. Returns the new deposit of a renewal.
   */
  @Writes()
  async end(m: Member, depositId: number, b: EndBody): Promise<{ id: number | null }> {
    (await this.access.scope({ ...m, whose: null })).need('deposit', depositId, 'write');
    const [row] = await this.rows([depositId]);
    if (!row) throw new NotFoundException(problem('common.noDeposit'));
    if (b.endTxId !== null) await this.checkTx(m, b.endTxId);
    if (row.outcome !== null) throw new ConflictException(problem('deposits.alreadyEnded'));
    if (b.closedOn <= row.startOn) throw new BadRequestException(problem('deposits.closedAfterStart'));
    if (b.outcome === 'broken' && b.closedOn > row.endOn)
      throw new BadRequestException(problem('deposits.brokenBeforeEnd'));
    return this.db.tx(async (q) => {
      await q.query('UPDATE deposits SET outcome = $2, closed_on = $3, received = $4 WHERE id = $1', [
        depositId,
        b.outcome,
        b.closedOn,
        b.received,
      ]);
      await this.link(q, m, depositId, 'end', b.endTxId);
      if (b.outcome !== 'renewed') return { id: null };
      const r = b.renewal!;
      const [made] = await q.query<{ id: number }>(
        `INSERT INTO deposits (household_id, user_id, bank, currency, amount, rate, start_on, end_on, capitalization,
                               renewed_from)
         SELECT household_id, user_id, bank, currency, $2, $3, $4, $5, $6, id FROM deposits WHERE id = $1 RETURNING id`,
        [depositId, b.received, r.rate, b.closedOn, endOf(r, b.closedOn), r.capitalization],
      );
      // The new one is seen as the old one was, also by those who set it by hand.
      await q.query(
        `INSERT INTO account_access (user_id, deposit_id, level) SELECT user_id, $2, level FROM account_access
         WHERE deposit_id = $1 ON CONFLICT (user_id, deposit_id) WHERE deposit_id IS NOT NULL DO UPDATE SET level = excluded.level`,
        [depositId, made!.id],
      );
      return { id: made!.id };
    });
  }

  /** Undoes `end`; a deposit made by the renewal goes away, unless it was itself ended or renewed since. */
  @Writes()
  async reopen(m: Member, depositId: number): Promise<void> {
    (await this.access.scope({ ...m, whose: null })).need('deposit', depositId, 'write');
    const [row] = await this.rows([depositId]);
    if (!row) throw new NotFoundException(problem('common.noDeposit'));
    if (row.outcome === null) return;
    await this.db.tx(async (q) => {
      if (row.renewedTo !== null) {
        const [next] = await this.rows([row.renewedTo]);
        if (next && next.outcome !== null) throw new ConflictException(problem('deposits.renewalEnded'));
        await this.link(q, m, row.renewedTo, 'start', null);
        await q.query('DELETE FROM deposits WHERE id = $1', [row.renewedTo]);
      }
      await this.link(q, m, depositId, 'end', null);
      await q.query('UPDATE deposits SET outcome = NULL, closed_on = NULL, received = NULL WHERE id = $1', [
        depositId,
      ]);
    });
  }

  /** Deposits the person sees in full whose last day is near or past and nobody said what happened, for reminders. */
  async ending(scope: Scope) {
    const rows = await this.rows(scope.ids('deposit'));
    return rows
      .filter((r) => r.closedOn === null)
      .map((r) => ({
        id: r.id,
        bank: r.bank,
        endOn: r.endOn,
        currency: r.currency,
        atEnd: outlook(r).atEnd,
      }));
  }

  private rows(ids: number[]): Promise<Row[]> {
    return this.db.query<Row>(
      `SELECT ${ROW} FROM deposits d LEFT JOIN users u ON u.id = d.user_id
       WHERE d.id = ANY($1::bigint[]) ORDER BY d.id`,
      [ids],
    );
  }

  /** NBP rates of the currencies of `rows` on each of `days`. */
  private async rates(rows: { currency: string }[], days: string[]): Promise<Map<string, Rates>> {
    const currencies = [...new Set(rows.map((r) => r.currency))].filter((c) => c !== 'PLN');
    const out = new Map<string, Rates>();
    if (!currencies.length) return out;
    const found = await this.db.query<{ currency: string; day: string; rate: number | null }>(
      `SELECT c AS currency, d::date::text AS day, fx_rate(c, d::date) AS rate
       FROM unnest($1::text[]) c CROSS JOIN unnest($2::date[]) d`,
      [currencies, days],
    );
    for (const f of found) out.set(f.currency, { ...out.get(f.currency), [f.day]: f.rate });
    return out;
  }

  /** The start and end transfers the person sees, with their accounts. */
  private async transfers(scope: Scope, rows: Row[]): Promise<Map<number, TransferRow>> {
    const ids = rows.flatMap((r) => [r.startTxId, r.endTxId]).filter((x) => x !== null);
    if (!ids.length) return new Map();
    const found = await this.db.query<TransferRow>(
      `SELECT t.id, t.date, t.amount::float8 AS amount, t.account_id AS "accountId", a.name AS "accountName",
              t.description
       FROM ${seenTx('$1')} t JOIN bank_accounts a ON a.id = t.account_id
       WHERE t.id = ANY($2::bigint[]) AND t.account_id = ANY($3::bigint[])`,
      [scope.member.id, ids, scope.whole.ids('bank')],
    );
    return new Map(found.map((t) => [t.id, t]));
  }

  /**
   * Points the start or the end of a deposit at transfer `txId` of an account the member may change, which then is an
   * own transfer; the transfer it pointed at before is no longer one. Null only unlinks.
   */
  private async link(q: Queryable, m: Member, depositId: number, side: 'start' | 'end', txId: number | null) {
    const column = side === 'start' ? 'start_tx_id' : 'end_tx_id';
    const [before] = await q.query<{ txId: number | null }>(
      `SELECT ${column} AS "txId" FROM deposits WHERE id = $1 FOR UPDATE`,
      [depositId],
    );
    if (before?.txId === txId) return;
    const scope = await this.access.scope({ ...m, whose: null });
    const writable = scope.ids('bank', 'write');
    if (before?.txId != null) {
      const [old] = await q.query<{ accountId: number }>(
        'SELECT account_id AS "accountId" FROM bank_tx WHERE id = $1',
        [before.txId],
      );
      if (old && writable.includes(old.accountId)) await endTransfers(q, [before.txId], writable);
    }
    await q.query(`UPDATE deposits SET ${column} = NULL WHERE id = $1`, [depositId]);
    if (txId === null) return;
    const [tx] = await q.query<{ accountId: number }>(
      `SELECT t.account_id AS "accountId" FROM ${seenTx('$2')} t WHERE t.id = $1 AND t.source <> 'personal'`,
      [txId, m.id],
    );
    scope.needRow('bank', tx?.accountId, 'write', 'bank.noTransaction');
    const [taken] = await q.query('SELECT 1 FROM deposits WHERE start_tx_id = $1 OR end_tx_id = $1', [txId]);
    if (taken) throw new ConflictException(problem('deposits.transferTaken'));
    await chooseTransfer(q, [txId], null, m.id, writable);
    await q.query(`UPDATE deposits SET ${column} = $2 WHERE id = $1`, [depositId, txId]);
  }

  /** A transfer the member may point at: on an account they may change, and not hidden from them. */
  private async checkTx(m: Member, txId: number) {
    const scope = await this.access.scope({ ...m, whose: null });
    const [tx] = await this.db.query<{ accountId: number }>(
      `SELECT t.account_id AS "accountId" FROM ${seenTx('$2')} t WHERE t.id = $1 AND t.source <> 'personal'`,
      [txId, m.id],
    );
    scope.needRow('bank', tx?.accountId, 'write', 'bank.noTransaction');
  }

  /** The owner to save; a person must live in the household. */
  private async owner(m: Member, owner: number | 'shared'): Promise<number | null> {
    if (owner === 'shared') return null;
    const person = await this.db.one('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
      owner,
      m.householdId,
    ]);
    if (!person) throw new BadRequestException(problem('deposits.pickOwner'));
    return owner;
  }

  /** Rates of another currency since the first day, fetched in the background. */
  private fetchRates(currency: string, from: string) {
    if (currency !== 'PLN') void this.sync.ensureFx(currency, from).catch(() => undefined);
  }

  private view(
    scope: Scope,
    r: Row,
    rates: Map<string, Rates>,
    day: string,
    transfers: Map<number, TransferRow>,
  ) {
    const level = scope.level('deposit', r.id) as Exclude<Level, 'hidden'>;
    const value = valueOn(r, day);
    const rate = r.currency === 'PLN' ? 1 : (rates.get(r.currency)?.[day] ?? null);
    const status: 'coming' | 'open' | 'waiting' | 'closed' =
      r.closedOn !== null ? 'closed' : day < r.startOn ? 'coming' : waiting(r, day) ? 'waiting' : 'open';
    const base = {
      id: r.id,
      bank: r.bank,
      currency: r.currency,
      level,
      status,
      /** Today's value with interest after tax; null before the first day and once the money came back. */
      value,
      /** The same in zloty at today's NBP rate; null without a rate. */
      pln: value === null || rate === null ? null : round2(value * rate),
      endOn: level === 'full' ? r.endOn : null,
      canChange: scope.allows('deposit', r.id, 'write'),
    };
    if (level !== 'full') return { ...base, full: null };
    const tx = (txId: number | null) => (txId === null ? null : (transfers.get(txId) ?? null));
    return {
      ...base,
      full: {
        owner: r.owner,
        ownerName: r.ownerName,
        amount: r.amount,
        rate: r.rate,
        startOn: r.startOn,
        capitalization: r.capitalization as Capitalization,
        /** Interest after tax counted up to today. */
        earned: value === null ? null : round2(value - r.amount),
        outlook: outlook(r),
        /** What the bank would likely give back if it were broken today. */
        brokenOffer: status === 'open' ? brokenOffer(r, day) : null,
        outcome: r.outcome,
        closedOn: r.closedOn,
        received: r.received,
        renewedFrom:
          r.renewedFrom !== null && scope.allows('deposit', r.renewedFrom, 'full') ? r.renewedFrom : null,
        renewedTo: r.renewedTo !== null && scope.allows('deposit', r.renewedTo, 'full') ? r.renewedTo : null,
        startTx: tx(r.startTxId),
        endTx: tx(r.endTxId),
      },
    };
  }
}
