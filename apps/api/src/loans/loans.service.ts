import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  countedParts,
  Imports,
  type Member,
  type Scope,
  seenTx,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { addDays, addMonths, daysBetween, today } from '../common/dates.js';
import { round, sumMoney } from '../common/money.js';
import { loanRemoval, removeKept, restoreKept } from '../common/removal.js';
import { Db, type Queryable } from '../db/db.service.js';
import {
  annex,
  type Fee,
  type Installment,
  type LoanEvent,
  type LoanTerms,
  overpaymentEffect,
  overpaymentFee,
  owedOn,
  plannedRates,
  type RatePlan,
  schedule,
  type Simulation,
  simulate,
  status,
  totals,
} from './engine.js';
import { DAY_COUNTS, type DayCount } from './calendar.js';
import { COST_KINDS, COST_WAYS, type Cost, costSums, payoutsOf } from './costs.js';
import {
  type Debit,
  dueDate,
  match,
  monthOf,
  type Paid,
  type Pin,
  real,
  stateOf,
  thisMonth,
  withBank,
} from './payments.js';
import { adoptAccounts } from './adopt.js';
import { payoff } from './payoff.js';
import { lines } from './saving.js';
import type { BankInstallment, LoanHistory } from './history.js';
import { type Reference, startOf, unrecorded } from './reference.js';
import { type RateKind, wiborOn } from '../prices/shared-rates.js';
import { readSent } from '../reading/reader.js';
import { problem, tr } from '../i18n/texts.js';

const SPENDING = 'NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date';

const isoDay = z.iso.date(tr('loans.giveDate'));
const money = z
  .number({ error: tr('common.giveAmount') })
  .positive(tr('loans.amountAboveZero'))
  .max(1e9, tr('common.amountTooLarge'));
const rate = z
  .number({ error: tr('loans.giveRate') })
  .min(0, tr('loans.rateNegative'))
  .max(100, tr('loans.ratePercent'));
const effect = z.enum(['shorter', 'lower'], { error: tr('loans.pickEffect') });

const optional = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? null);

const Installments = z
  .array(
    z.object({
      date: isoDay,
      payment: money,
      principal: z.number().min(-1e9).max(1e9).nullable(),
      balance: z.number().min(0).max(1e9),
    }),
  )
  .max(1200);
export const BankInstallments = z.object({ installments: Installments });

const LoanFields = z.object({
  name: z
    .string({ error: tr('common.giveName') })
    .trim()
    .min(1, tr('common.giveName'))
    .max(60),
  bank: z.string().trim().max(60).default(''),
  amount: money,
  firstDue: isoDay.refine((d) => d >= '1990-01-01' && d <= '2100-12-31', tr('loans.giveFirstDue')),
  months: z
    .number({ error: tr('loans.giveInstallmentCount') })
    .int(tr('loans.installmentCountWhole'))
    .min(1, tr('loans.giveInstallmentCount'))
    .max(600, tr('loans.max600Installments')),
  rate: optional(rate),
  kind: z.enum(['equal', 'decreasing'], { error: tr('loans.pickInstallmentKind') }),
  rateType: z.enum(['fixed', 'periodic', 'variable'], { error: tr('loans.pickRateType') }).default('fixed'),
  fixedUntil: optional(isoDay),
  indexName: z.string().trim().max(30).default(''),
  indexRate: optional(
    z
      .number({ error: tr('loans.giveIndex') })
      .min(-10, tr('loans.indexPercent'))
      .max(100, tr('loans.indexPercent')),
  ),
  margin: optional(
    z
      .number({ error: tr('loans.giveMargin') })
      .min(0, tr('loans.marginNegative'))
      .max(100, tr('loans.marginPercent')),
  ),
  grace: z
    .number({ error: tr('loans.giveMonths') })
    .int(tr('loans.monthsWhole'))
    .min(0, tr('loans.graceNegative'))
    .max(599)
    .default(0),
  /** The day the contract was signed. */
  signed: optional(isoDay),
  /** Tranches, paid out or planned; without any the whole amount came at once. */
  payouts: z
    .array(z.object({ date: isoDay, amount: money }))
    .max(60, tr('loans.max60Payouts'))
    .default([]),
  costs: z
    .array(
      z.object({
        kind: z.enum(COST_KINDS).default('other'),
        amount: money,
        way: z.enum(COST_WAYS),
        date: isoDay,
        until: optional(isoDay),
      }),
    )
    .max(40, tr('loans.max40Costs'))
    .default([]),
  dayCount: z.enum(DAY_COUNTS).default('months'),
  workingDays: z.boolean().default(false),
  /** The equal installment written in the contract. */
  payment: optional(money),
  feePercent: optional(
    z
      .number({ error: tr('loans.giveFee') })
      .min(0, tr('loans.feeNegative'))
      .max(10, tr('loans.max10Percent')),
  ),
  feeUntil: optional(isoDay),
  homeValue: optional(money),
  payer: z
    .union([z.number().int().positive(), z.literal('joint')], { error: tr('loans.pickPayer') })
    .nullish()
    .transform((v) => v ?? null),
  accountId: optional(z.number().int().positive()),
  dueDay: optional(
    z
      .number({ error: tr('loans.giveDayOfMonth') })
      .int(tr('loans.dayOfMonthRange'))
      .min(1, tr('loans.dayOfMonthRange'))
      .max(31, tr('loans.dayOfMonthRange')),
  ),
  envelopeId: optional(z.number().int().positive()),
  /** The bank's own list, saved together with the loan; without it the kept one stays. */
  installments: Installments.optional(),
});

const loanRules = (b: z.infer<typeof LoanFields>, ctx: z.RefinementCtx) => {
  const need = (ok: boolean, path: string, message: string) => {
    if (!ok) ctx.addIssue({ code: 'custom', path: [path], message });
  };
  need(b.rateType === 'variable' || b.rate !== null, 'rate', tr('loans.giveRate'));
  if (b.rateType !== 'fixed') {
    need(b.indexRate !== null, 'indexRate', tr('loans.giveIndex'));
    need(b.margin !== null, 'margin', tr('loans.giveBankMargin'));
  }
  if (b.rateType === 'periodic') {
    need(b.fixedUntil !== null, 'fixedUntil', tr('loans.giveFixedUntil'));
    need(!b.fixedUntil || b.fixedUntil >= b.firstDue, 'fixedUntil', tr('loans.fixedEndsEarly'));
  }
  need(b.grace < b.months, 'grace', tr('loans.graceTooLong'));
  const paid = payoutsOf(b);
  need(!paid.length || paid[0]!.date < b.firstDue, 'payouts', tr('loans.payoutAfterFirst'));
  need(
    !paid.length || paid.at(-1)!.date < addMonths(b.firstDue, b.months - 1),
    'payouts',
    tr('loans.payoutAfterEnd'),
  );
  need(sumMoney(paid.map((p) => p.amount)) <= b.amount + 0.005, 'payouts', tr('loans.payoutsAboveAmount'));
  const interest = (b.amount * (b.rate ?? 0)) / 1200;
  need(
    b.payment === null || b.kind !== 'equal' || b.payment > interest,
    'payment',
    tr('loans.paymentTooLow'),
  );
};

/** Without a fixed period the rate is the index plus the margin from the start. */
const settle = (b: z.infer<typeof LoanFields>) => ({
  ...b,
  payouts: [...b.payouts].sort((x, y) => x.date.localeCompare(y.date)),
  payment: b.kind === 'equal' ? b.payment : null,
  rate: b.rateType === 'variable' ? round(b.indexRate! + b.margin!, 4) : b.rate!,
  fixedUntil: b.rateType === 'periodic' ? b.fixedUntil : null,
  indexName: b.rateType === 'fixed' ? '' : b.indexName,
  indexRate: b.rateType === 'fixed' ? null : b.indexRate,
  margin: b.rateType === 'fixed' ? null : b.margin,
  feeUntil: b.feePercent ? b.feeUntil : null,
});

export const NewLoan = LoanFields.superRefine(loanRules).transform(settle);
export type NewLoan = z.infer<typeof NewLoan>;

const NUMBERS = [
  'amount',
  'months',
  'rate',
  'indexRate',
  'margin',
  'grace',
  'payment',
  'feePercent',
  'homeValue',
  'accountId',
  'dueDay',
  'envelopeId',
];
/** A list travels in the query as JSON, a tick as a word. */
const fromQuery = (k: string, v: string): unknown => {
  if (k === 'payouts' || k === 'costs') {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return k === 'workingDays' ? v === 'true' : numeric(k, v) ? Number(v) : v;
};
const numeric = (k: string, v: string) => NUMBERS.includes(k) || (k === 'payer' && v !== 'joint');
/** The same loan from a query string, for the preview in the form. */
export const LoanQuery = z.preprocess(
  (q) =>
    Object.fromEntries(
      Object.entries(q as Record<string, string>)
        .filter(([, v]) => v !== '')
        .map(([k, v]) => [k, fromQuery(k, v)]),
    ),
  NewLoan,
);

export const NewEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overpayment'), date: isoDay, amount: money, effect }),
  z.object({ type: z.literal('rate'), date: isoDay, rate }),
  z.object({ type: z.literal('balance'), date: isoDay, amount: money }),
]);
export type NewEvent = z.infer<typeof NewEvent>;

export const PinPayment = z.object({
  txId: z
    .number({ error: tr('loans.pickTransaction') })
    .int()
    .positive(),
});
export type PinPayment = z.infer<typeof PinPayment>;

export const SimulationQuery = z.object({
  amount: z.coerce.number().pipe(money),
  monthly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  effect: effect.default('shorter'),
  from: isoDay.optional(),
  /** Percent a year savings pay before tax; with it the answer also has the lines of both ways. */
  saving: z.coerce.number().min(0).max(30).optional(),
});

export const PayoffQuery = z.object({
  extra: z.coerce
    .number({ error: tr('common.giveAmount') })
    .min(0, tr('common.amountNegative'))
    .max(1e6, tr('common.amountTooLarge'))
    .default(0),
});
export const AnnexQuery = z.object({
  cost: z.coerce
    .number({ error: tr('loans.giveAnnexCost') })
    .min(0, tr('loans.costNegative'))
    .max(1e7, tr('common.amountTooLarge')),
  rate: z.coerce.number().pipe(rate),
  months: z.coerce
    .number({ error: tr('loans.giveMonths') })
    .int(tr('loans.monthsWhole'))
    .min(1, tr('loans.giveMonths'))
    .max(600, tr('loans.max600Months')),
});

export interface LoanRow {
  id: number;
  name: string;
  bank: string;
  amount: number;
  firstDue: string;
  months: number;
  rate: number;
  kind: 'equal' | 'decreasing';
  rateType: 'fixed' | 'periodic' | 'variable';
  fixedUntil: string | null;
  indexName: string;
  indexRate: number | null;
  margin: number | null;
  grace: number;
  signed: string | null;
  payouts: { date: string; amount: number }[];
  costs: Cost[];
  dayCount: DayCount;
  workingDays: boolean;
  payment: number | null;
  feePercent: number | null;
  feeUntil: string | null;
  homeValue: number | null;
  /** A person of the household, `joint` for everyone together, or not said. */
  payer: number | 'joint' | null;
  accountId: number | null;
  dueDay: number | null;
  envelopeId: number | null;
}
export interface EventRow {
  id: number;
  type: 'overpayment' | 'rate' | 'balance';
  date: string;
  amount: number | null;
  rate: number | null;
  effect: 'shorter' | 'lower' | null;
}

const LOAN = `id, name, bank, amount, first_due AS "firstDue", months, rate, kind, rate_type AS "rateType",
  fixed_until AS "fixedUntil", index_name AS "indexName", index_rate AS "indexRate", margin, grace,
  signed, payouts, costs, day_count AS "dayCount", working_days AS "workingDays", payment,
  fee_percent AS "feePercent", fee_until AS "feeUntil", home_value AS "homeValue",
  CASE WHEN payer_joint THEN to_jsonb('joint'::text) ELSE to_jsonb(payer_id) END AS payer,
  account_id AS "accountId", due_day AS "dueDay", envelope_id AS "envelopeId"`;
const COLUMNS = [
  'name',
  'bank',
  'amount',
  'first_due',
  'months',
  'rate',
  'kind',
  'rate_type',
  'fixed_until',
  'index_name',
  'index_rate',
  'margin',
  'grace',
  'fee_percent',
  'fee_until',
  'home_value',
  'payer_id',
  'payer_joint',
  'account_id',
  'due_day',
  'envelope_id',
  'signed',
  'payouts',
  'costs',
  'day_count',
  'working_days',
  'payment',
];
const values = (b: NewLoan) => [
  b.name,
  b.bank,
  b.amount,
  b.firstDue,
  b.months,
  b.rate,
  b.kind,
  b.rateType,
  b.fixedUntil,
  b.indexName,
  b.indexRate,
  b.margin,
  b.grace,
  b.feePercent,
  b.feeUntil,
  b.homeValue,
  typeof b.payer === 'number' ? b.payer : null,
  b.payer === 'joint',
  b.accountId,
  b.dueDay,
  b.envelopeId,
  b.signed,
  JSON.stringify(b.payouts),
  JSON.stringify(b.costs),
  b.dayCount,
  b.workingDays,
  b.payment,
];
const toEvent = (e: EventRow): LoanEvent =>
  e.type === 'rate'
    ? { type: 'rate', date: e.date, rate: e.rate! }
    : e.type === 'balance'
      ? { type: 'balance', date: e.date, amount: e.amount! }
      : { type: 'overpayment', date: e.date, amount: e.amount!, effect: e.effect! };

/** The loan as the engine takes it: costs added to the principal are payouts too. */
const termsOf = <T extends LoanTerms & { payouts: { date: string; amount: number }[]; costs: Cost[] }>(
  l: T,
): T => ({
  ...l,
  payouts: payoutsOf(l),
});

type Terms = Omit<NewLoan, 'name' | 'bank' | 'homeValue' | 'payer' | 'accountId' | 'dueDay' | 'envelopeId'>;

/** Index plus margin after the fixed period, or none for a fixed rate. */
const ratePlan = (l: Terms): RatePlan | null =>
  l.rateType === 'fixed'
    ? null
    : {
        fixedUntil: l.rateType === 'periodic' ? l.fixedUntil : null,
        forecast: round(l.indexRate! + l.margin!, 4),
      };
const feeOf = (l: Terms): Fee | null => (l.feePercent ? { percent: l.feePercent, until: l.feeUntil } : null);
/** What the schedule needs: the rate changes the contract implies first, so recorded ones win. */
const eventsOf = (l: Terms, events: EventRow[], day: string): LoanEvent[] => [
  ...plannedRates(ratePlan(l), day),
  ...events.map(toEvent),
];

/** The numbers on the list and in the form's preview, from one place so they always agree. */
export function summary(l: Terms, events: EventRow[], day: string) {
  const terms = termsOf(l);
  const rows = schedule(terms, eventsOf(l, events, day));
  const s = status(terms, rows, day);
  const due = s.next ?? s.current;
  return {
    balance: s.balance,
    payment: due?.payment ?? 0,
    principal: due?.principal ?? 0,
    interest: due?.interest ?? 0,
    dueRate: due?.rate ?? l.rate,
    dueDate: due?.date ?? null,
    firstPayment: rows[0]?.payment ?? 0,
    paidCount: s.paidCount,
    leftCount: s.leftCount,
    end: s.last?.date ?? null,
    totalInterest: totals(rows).interest,
  };
}

@Injectable()
export class LoansService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /**
   * Loans seen at least by their balance: the summary of each, its changes only on the loan's page. Of a loan
   * seen by its balance alone: that balance and the next installment, nothing its terms could be told from.
   */
  async list(m: Member | Scope) {
    const scope = 'member' in m ? m : await this.access.scope(m);
    const ids = scope.ids('loan', 'balance');
    const loans = await this.db.query<LoanRow>(
      `SELECT ${LOAN} FROM loans WHERE id = ANY($1::bigint[]) ORDER BY created_at, id`,
      [ids],
    );
    const events = await this.db.query<EventRow & { loanId: number }>(
      `SELECT e.id, e.loan_id AS "loanId", e.type, e.date, e.amount, e.rate, e.effect
       FROM loan_events e WHERE e.loan_id = ANY($1::bigint[])`,
      [ids],
    );
    const day = today();
    return (await this.present(scope, loans)).map((loan) => {
      const s = summary(
        loan,
        events.filter((e) => e.loanId === loan.id),
        day,
      );
      if (scope.level('loan', loan.id) === 'full') return { ...loan, ...s, level: 'full' as const };
      return {
        id: loan.id,
        name: loan.name,
        bank: loan.bank,
        balance: s.balance,
        payment: s.payment,
        dueDate: s.dueDate,
        canChange: false,
        canUpload: false,
        level: 'balance' as const,
      };
    });
  }

  /**
   * Installments from `from` to `to` of the loans seen at least by their balance, like the next one on the list;
   * their principal and interest only with the loan in full. `debits` stand in for the loan's account when the member does not see one on the loan.
   */
  async installments(scope: Scope, from: string, to: string, debits: Debit[] = []) {
    const loans = await this.schedules(scope, 'balance');
    const [first, last] = [addDays(from, -40), addDays(to, 40)];
    const found = await Promise.all(
      loans.map(async (loan) => {
        const rows = loan.rows.filter((r) => {
          const due = dueDate(r.date, loan.dueDay);
          return due >= first && due <= last;
        });
        return (await this.matched(scope, loan, rows, from, to, debits))
          .filter((p) => p.due >= from && p.due <= to)
          .map((p) => ({
            loanId: loan.id,
            name: loan.name,
            bank: loan.bank,
            date: p.due,
            payment: p.row.payment,
            principal: scope.allows('loan', loan.id, 'full') ? p.row.principal : null,
            interest: scope.allows('loan', loan.id, 'full') ? p.row.interest : null,
            txId: p.txId,
          }));
      }),
    );
    return found.flat();
  }

  /**
   * The loans seen in full together: as they go now, and with `extra` a month by the highest rate or the smallest
   * balance. `skipped`: unpaid loans seen only by their balance.
   */
  async payoff(m: Member, extra: number) {
    const scope = await this.access.scope(m);
    const day = today();
    const all = (await this.schedules(scope, 'balance')).map((l) => ({
      loan: l,
      now: status(termsOf(l), l.rows, day),
      left: l.rows.filter((r) => r.date > day),
    }));
    const unpaid = all.filter((l) => l.now.balance > 0 && l.left.length);
    const open = unpaid.filter((l) => scope.allows('loan', l.loan.id, 'full'));
    const debts = open.map(({ loan, now, left }) => ({
      id: loan.id,
      kind: loan.kind,
      balance: now.balance,
      rows: left,
      fee: feeOf(loan),
    }));
    return {
      loans: open.map(({ loan, now, left }) => ({
        id: loan.id,
        name: loan.name,
        balance: now.balance,
        rate: left[0]!.rate,
        payment: left[0]!.payment,
      })),
      skipped: unpaid.length - open.length,
      now: payoff(debts),
      avalanche: payoff(debts, extra, 'avalanche'),
      snowball: payoff(debts, extra, 'snowball'),
    };
  }

  /** Schedules of the loans seen in full (or at least by `need`), built like on the loan's page. */
  async schedules(scope: Scope, need: 'balance' | 'full' = 'full') {
    const ids = scope.ids('loan', need);
    const [loans, events] = await Promise.all([
      this.db.query<LoanRow>(
        `SELECT ${LOAN} FROM loans WHERE id = ANY($1::bigint[]) ORDER BY created_at, id`,
        [ids],
      ),
      this.db.query<EventRow & { loanId: number }>(
        `SELECT e.id, e.loan_id AS "loanId", e.type, e.date, e.amount, e.rate, e.effect
         FROM loan_events e WHERE e.loan_id = ANY($1::bigint[])`,
        [ids],
      ),
    ]);
    const day = today();
    return loans.map((loan) => {
      const own = events.filter((e) => e.loanId === loan.id);
      const terms = termsOf(loan);
      const rows = schedule(terms, eventsOf(loan, own, day));
      const overpaid = own.flatMap((e) =>
        e.type === 'overpayment' ? [{ date: e.date, amount: e.amount! }] : [],
      );
      return { ...loan, rows, owed: (at: string) => owedOn(terms, rows, overpaid, at) };
    });
  }

  /**
   * Each loan seen in full with its schedule, and the one it would have without what was overpaid; that is not known
   * (`plain` is empty) when a balance from the bank was typed in after an overpayment.
   */
  async outcomes(scope: Scope) {
    const ids = scope.ids('loan', 'full');
    const [loans, events] = await Promise.all([
      this.schedules(scope),
      this.db.query<EventRow & { loanId: number }>(
        `SELECT e.id, e.loan_id AS "loanId", e.type, e.date, e.amount, e.rate, e.effect
         FROM loan_events e WHERE e.loan_id = ANY($1::bigint[]) ORDER BY e.date, e.id`,
        [ids],
      ),
    ]);
    const day = today();
    return loans.map((loan) => {
      const own = events.filter((e) => e.loanId === loan.id);
      const overpaid = own.filter((e) => e.type === 'overpayment');
      const mixed = own.some((e) => e.type === 'balance' && overpaid.some((o) => o.date <= e.date));
      const without = own.filter((e) => e.type !== 'overpayment');
      return {
        loan,
        overpaid: overpaid.map((e) => ({ date: e.date, amount: e.amount! })),
        rates: own.filter((e) => e.type === 'rate').map((e) => ({ date: e.date, rate: e.rate! })),
        plain: !overpaid.length || mixed ? [] : schedule(termsOf(loan), eventsOf(loan, without, day)),
      };
    });
  }

  /** Tranches and installments from a bank's file, for the form and for comparing with the schedule. */
  async history(file: { name: string; data: Uint8Array }): Promise<LoanHistory> {
    const read = await readSent('loan', file);
    if (!read) throw new BadRequestException(problem('loans.unknownHistory'));
    return read;
  }

  /** Keeps the installments of the bank's list with the loan, in place of those kept before. */
  @Imports()
  async keepHistory(m: Member, id: number, rows: BankInstallment[]): Promise<void> {
    (await this.access.scope(m)).needRow('loan', id, 'upload', tr('loans.noLoan'));
    await this.db.tx((q) => this.saveHistory(q, m.householdId, id, rows));
  }

  private async saveHistory(q: Queryable, householdId: number, id: number, rows: BankInstallment[]) {
    await q.query('DELETE FROM loan_history WHERE loan_id = $1', [id]);
    await q.query(
      `INSERT INTO loan_history (loan_id, date, payment, principal, balance)
       SELECT $1, * FROM unnest($2::date[], $3::numeric[], $4::numeric[], $5::numeric[])
       ON CONFLICT DO NOTHING`,
      [
        id,
        rows.map((r) => r.date),
        rows.map((r) => r.payment),
        rows.map((r) => r.principal),
        rows.map((r) => r.balance),
      ],
    );
    await adoptAccounts(q, householdId);
  }

  private kept(loanId: number): Promise<BankInstallment[]> {
    return this.db.query<BankInstallment>(
      'SELECT date, payment, principal, balance FROM loan_history WHERE loan_id = $1 ORDER BY date',
      [loanId],
    );
  }

  /** The kept installments with their transactions: how many have one, and those a person has to pick for. */
  private async links(scope: Scope, loan: LoanRow, rows: Installment[], kept: BankInstallment[]) {
    if (!kept.length || loan.accountId === null || !scope.allows('bank', loan.accountId, 'full')) return null;
    const known = rows.filter((r) => real(r, kept));
    const paid = await this.matched(scope, loan, known, kept[0]!.date, kept.at(-1)!.date);
    const open = paid.filter((p) => p.txId === null && p.maybe?.length);
    const txs = await this.db.query<{ id: number; date: string; amount: number; description: string }>(
      `SELECT t.id, t.date, t.amount, t.description FROM ${seenTx('$2')} t WHERE t.id = ANY($1::bigint[]) ORDER BY t.date, t.id`,
      [open.flatMap((p) => p.maybe!), scope.member.id],
    );
    return {
      linked: paid.filter((p) => p.txId !== null).length,
      open: open.map((p) => ({
        date: p.row.date,
        payment: p.row.payment,
        maybe: txs.filter((t) => p.maybe!.includes(t.id)),
      })),
    };
  }

  @Writes()
  async create(m: Member, b: NewLoan) {
    await this.checkLinks(await this.access.scope(m), b, null);
    return this.db.tx(async (q) => {
      const [loan] = await q.query<{ id: number }>(
        `INSERT INTO loans (household_id, user_id, ${COLUMNS.join(', ')})
       VALUES ($1, $2, ${COLUMNS.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING id`,
        [m.householdId, m.id, ...values(b)],
      );
      if (b.installments) await this.saveHistory(q, m.householdId, loan!.id, b.installments);
      return loan!;
    });
  }

  /** Changes the contract; overpayments, rate changes and bank balances stay. */
  @Writes()
  async update(m: Member, id: number, b: NewLoan): Promise<void> {
    const scope = await this.access.scope(m);
    scope.needRow('loan', id, 'write', tr('loans.noLoan'));
    const saved = await this.db.one<{ accountId: number | null }>(
      'SELECT account_id AS "accountId" FROM loans WHERE id = $1',
      [id],
    );
    b = await this.checkLinks(scope, b, saved?.accountId ?? null);
    await this.db.tx(async (q) => {
      await q.query(
        `UPDATE loans SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [id, ...values(b)],
      );
      if (b.installments) await this.saveHistory(q, m.householdId, id, b.installments);
    });
  }

  /** What the form would save: for a new loan, or for a saved one together with its changes. */
  async preview(m: Member, b: NewLoan, id?: number) {
    const events = id === undefined ? [] : (await this.load(m, id, 'full')).events;
    return summary(b, events, today());
  }

  async details(m: Member, id: number) {
    const scope = await this.access.scope(m);
    const { loan: row, events } = await this.load(scope, id, 'full');
    const [loan] = await this.present(scope, [row]);
    const day = today();
    const all = eventsOf(loan, events, day);
    const terms = termsOf(loan);
    const rows = schedule(terms, all);
    const due = thisMonth(await this.paid(scope, row, rows, day), day);
    const base = schedule(
      terms,
      eventsOf(
        loan,
        events.filter((e) => e.type === 'rate'),
        day,
      ),
    );
    const plan = ratePlan(loan);
    const kept = await this.kept(id);
    const own = all.slice(all.length - events.length);
    const now = status(terms, rows, day);
    const reference = await this.reference(loan);
    const compared = loan.homeValue && now.leftCount ? await this.newest(['home_loan']) : null;
    return {
      loan,
      events: events.map((e, i) => ({
        ...e,
        result: e.type === 'overpayment' ? overpaymentEffect(terms, all, own[i]) : null,
      })),
      today: day,
      forecast: plan && {
        rate: plan.forecast,
        from: plan.fixedUntil && plan.fixedUntil > day ? plan.fixedUntil : day,
      },
      schedule: rows,
      history: kept,
      links: await this.links(scope, row, rows, kept),
      installment: due && (await this.describe(scope, due, day)),
      status: now,
      reference,
      /** The reference rate moved and no rate was recorded since. */
      unrecorded: now.leftCount
        ? unrecorded(
            loan,
            events.filter((e) => e.type === 'rate').map((e) => e.date),
            reference,
            day,
          )
        : null,
      /** The average rate of new home loans, to compare a home loan with. */
      average: compared?.get('home_loan') ?? null,
      totals: totals(rows),
      costs: costSums(loan.costs, rows.at(-1)?.date ?? null),
      withoutOverpayments: events.some((e) => e.type === 'overpayment')
        ? { totals: totals(base), dates: base.map((r) => r.date), balance: base.map((r) => r.balance) }
        : null,
    };
  }

  /** What goes with the loan, to say it before removing it. */
  async removal(m: Member, id: number) {
    const scope = await this.access.scope(m);
    scope.need('loan', id, 'write');
    return loanRemoval(this.db, scope.whole, id);
  }

  /** Kept for a day with everything that hung on it; transactions stay and only lose their installment. */
  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('loan', id, 'write');
    await this.db.tx((q) => removeKept(q, m, 'loans', id));
  }

  @Writes()
  async restore(m: Member, id: number): Promise<void> {
    const done = await this.db.tx((q) => restoreKept(q, m, 'loans', id));
    if (done !== 'done') throw new NotFoundException(problem('loans.noLoan'));
  }

  /** Records a change; `dryRun` only checks it. Either way says how the loan looks with it. */
  @Writes()
  async addEvent(m: Member, id: number, e: NewEvent, dryRun = false) {
    const { loan, events } = await this.load(m, id, 'write');
    if (e.type === 'balance') {
      if (e.date < loan.firstDue) throw new BadRequestException(problem('loans.balanceTooEarly'));
      if (e.date > today()) throw new BadRequestException(problem('loans.balanceInFuture'));
    }
    if (e.type === 'overpayment') {
      const rows = schedule(termsOf(loan), eventsOf(loan, events, today()));
      if (e.date < loan.firstDue) {
        throw new BadRequestException(problem('loans.overpaymentTooEarly'));
      }
      if (e.date > today()) {
        throw new BadRequestException(problem('loans.overpaymentInFuture'));
      }
      if (rows.length && e.date >= rows[rows.length - 1].date) {
        throw new BadRequestException(problem('loans.alreadyPaidOff'));
      }
    }
    const row: Omit<EventRow, 'id'> = {
      type: e.type,
      date: e.date,
      amount: e.type === 'rate' ? null : e.amount,
      rate: e.type === 'rate' ? e.rate : null,
      effect: e.type === 'overpayment' ? e.effect : null,
    };
    const day = today();
    const after = summary(loan, [...events, { id: 0, ...row }], day);
    if (dryRun) return { id: null, before: summary(loan, events, day), after };
    const saved = await this.db.first<{ id: number }>(
      `INSERT INTO loan_events (loan_id, type, date, amount, rate, effect)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [loan.id, row.type, row.date, row.amount, row.rate, row.effect],
    );
    return { id: saved.id, after };
  }

  @Writes()
  async removeEvent(m: Member, id: number, eventId: number): Promise<void> {
    (await this.access.scope(m)).needRow('loan', id, 'write', tr('loans.noChange'));
    const gone = await this.db.query('DELETE FROM loan_events WHERE id = $1 AND loan_id = $2 RETURNING id', [
      eventId,
      id,
    ]);
    if (!gone.length) throw new NotFoundException(problem('loans.noChange'));
  }

  async simulate(
    m: Member,
    id: number,
    { saving, ...s }: Omit<Simulation, 'from'> & { from?: string; saving?: number },
  ) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const from = [day, loan.firstDue, s.from ?? ''].reduce((a, b) => (b > a ? b : a));
    const [terms, all, asked, fee] = [
      termsOf(loan),
      eventsOf(loan, events, day),
      { ...s, from },
      feeOf(loan),
    ];
    const result = simulate(terms, all, asked, fee);
    if (saving === undefined) return result;
    return {
      ...result,
      lines: lines(terms, all, asked, saving, (date, amount) => overpaymentFee(fee, date, amount)),
    };
  }

  /** The newest monthly rate of each kind; `old`: its office should have given a newer one by now. */
  private async newest(kinds: RateKind[]) {
    const month = `${today().slice(0, 7)}-01`;
    const rows = await this.db.query<{ kind: RateKind; since: string; rate: number }>(
      `SELECT DISTINCT ON (kind) kind, since, rate FROM shared_rates WHERE kind = ANY($1::text[])
       ORDER BY kind, since DESC`,
      [kinds],
    );
    // Averages of a month come some weeks after it; bonds change every month.
    return new Map(
      rows.map((r) => [
        r.kind,
        {
          rate: r.rate,
          month: r.since.slice(0, 7),
          old: r.since < addMonths(month, r.kind === 'bond' ? 0 : -4),
        },
      ]),
    );
  }

  /** The NBP reference rate since the loan was given out, for a loan that follows the market. */
  private async reference(l: Terms): Promise<Reference[]> {
    if (l.rateType === 'fixed') return [];
    return this.db.query<Reference>(
      `SELECT since, rate FROM shared_rates WHERE kind = 'nbp_ref' AND since <= $2 AND since >= coalesce(
         (SELECT max(since) FROM shared_rates WHERE kind = 'nbp_ref' AND since <= $1), $1::date) ORDER BY since`,
      [startOf(l), today()],
    );
  }

  /**
   * What saving pays today, and the money set aside for a rainy day: what the home spends a month, as in the last
   * three full months, and what stands on its accounts in zloty. Null where nothing is known.
   */
  async savingRates(m: Member) {
    const scope = await this.access.scope(m);
    const month = `${today().slice(0, 7)}-01`;
    const [rates, spent, held] = await Promise.all([
      this.newest(['deposit', 'bond']),
      this.db.one<{ spent: number; months: number }>(
        `SELECT coalesce(sum(-t.pln), 0) AS spent, count(DISTINCT date_trunc('month', t.date))::int AS months
         FROM ${countedParts('$4')} t WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING}`,
        [scope.home(), addMonths(month, -3), addDays(month, -1), scope.member.id],
      ),
      this.db.one<{ held: number | null }>(
        `SELECT sum(balance) AS held FROM bank_accounts
         WHERE id = ANY($1::bigint[]) AND currency = 'PLN' AND balance IS NOT NULL`,
        [scope.home()],
      ),
    ]);
    return {
      deposit: rates.get('deposit') ?? null,
      bond: rates.get('bond') ?? null,
      monthlySpending: spent?.months ? Math.round(spent.spent / spent.months) : null,
      savings: held?.held ?? null,
    };
  }

  async annex(m: Member, id: number, a: z.infer<typeof AnnexQuery>) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const r = annex(termsOf(loan), eventsOf(loan, events, day), { ...a, from: day });
    if (!r) throw new BadRequestException(problem('loans.nothingToChange'));
    return r;
  }

  /** What the form offers: people of the household, accounts seen in full and envelopes the member sees. */
  async choices(m: Member) {
    const scope = (await this.access.scope(m)).whole;
    const [people, accounts, envelopes] = await Promise.all([
      this.db.query<{ id: number; name: string }>(
        'SELECT id, name FROM users WHERE household_id = $1 AND disabled_at IS NULL ORDER BY id',
        [scope.householdId],
      ),
      this.db.query<{ id: number; name: string }>(
        'SELECT id, name FROM bank_accounts WHERE id = ANY($1::bigint[]) ORDER BY name, id',
        [scope.ids('bank', 'full')],
      ),
      this.db.query<{ id: number; name: string }>(
        `SELECT e.id, e.name FROM envelopes e WHERE e.household_id = $1
         AND ${seesPersonal('e.user_id', scope.member)} ORDER BY e.name, e.id`,
        [scope.householdId],
      ),
    ]);
    // Switched off, also an average stored earlier is not offered.
    const wibor = await this.newest(wiborOn() ? ['wibor_1m', 'wibor_3m', 'wibor_6m'] : []);
    return {
      people,
      accounts,
      envelopes,
      wibor: [...wibor].map(([kind, r]) => ({
        months: Number(kind.slice(6, 7)),
        rate: r.rate,
        month: r.month,
      })),
    };
  }

  /** The installment of a bank transaction, and the loans it could be pinned to. */
  async paymentOf(m: Member, txId: number) {
    const scope = await this.access.scope(m);
    const tx = await this.debit(scope, txId);
    const loans = scope.whole.ids('loan', 'write');
    const pinnable = await this.db.query<{ id: number; name: string }>(
      'SELECT id, name FROM loans WHERE id = ANY($1::bigint[]) ORDER BY created_at, id',
      [loans],
    );
    const found = await this.find(scope, tx);
    return {
      payment: found && {
        loanId: found.loan.id,
        name: found.loan.name,
        canChange: scope.allows('loan', found.loan.id, 'write'),
        ...(await this.describe(scope, found.paid, today())),
      },
      loans: tx.amount < 0 ? pinnable : [],
    };
  }

  /** A person says this transaction paid the loan's installment of the nearest month. */
  @Writes()
  async pin(m: Member, id: number, txId: number) {
    const scope = await this.access.scope(m);
    const { loan, events } = await this.load(scope, id, 'write');
    const tx = await this.debit(scope, txId);
    if (tx.amount >= 0) throw new BadRequestException(problem('loans.onlyExpense'));
    const rows = schedule(termsOf(loan), eventsOf(loan, events, today()));
    const near = rows
      .map((r) => dueDate(r.date, loan.dueDay))
      .sort((a, b) => Math.abs(daysBetween(tx.date, a)) - Math.abs(daysBetween(tx.date, b)))[0];
    if (!near || Math.abs(daysBetween(tx.date, near)) > 31)
      throw new BadRequestException(problem('loans.noInstallmentNear'));
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM loan_payments WHERE tx_id = $1', [txId]);
      await q.query(
        `INSERT INTO loan_payments (loan_id, month, tx_id) VALUES ($1, $2, $3)
         ON CONFLICT (loan_id, month) DO UPDATE SET tx_id = excluded.tx_id`,
        [id, monthOf(near), txId],
      );
    });
  }

  /** A person says this transaction is not the loan's installment; that month then has none. */
  @Writes()
  async unpin(m: Member, id: number, txId: number): Promise<void> {
    const scope = await this.access.scope(m);
    scope.needRow('loan', id, 'write', tr('loans.noLoan'));
    const found = await this.find(scope, await this.debit(scope, txId), id);
    if (!found) throw new NotFoundException(problem('loans.notInstallment'));
    await this.db.query(
      `INSERT INTO loan_payments (loan_id, month, tx_id) VALUES ($1, $2, NULL)
       ON CONFLICT (loan_id, month) DO UPDATE SET tx_id = NULL`,
      [id, monthOf(found.paid.due)],
    );
  }

  /** Checks the person, account and envelope; keeps an account the person does not see. */
  private async checkLinks(scope: Scope, b: NewLoan, saved: number | null): Promise<NewLoan> {
    if (typeof b.payer === 'number') {
      const person = await this.db.one('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
        b.payer,
        scope.householdId,
      ]);
      if (!person) throw new BadRequestException(problem('loans.pickHouseholdPayer'));
    }
    if (b.accountId === null && saved !== null && scope.level('bank', saved) === 'hidden') {
      b = { ...b, accountId: saved };
    } else if (b.accountId !== null && b.accountId !== saved) {
      scope.need('bank', b.accountId, 'full');
    }
    if (b.envelopeId !== null) {
      const envelope = await this.db.one(
        `SELECT 1 FROM envelopes e WHERE e.id = $1 AND e.household_id = $2 AND ${seesPersonal('e.user_id', scope.member)}`,
        [b.envelopeId, scope.householdId],
      );
      if (!envelope) throw new NotFoundException(problem('loans.noEnvelope'));
    }
    return b;
  }

  /** Names of the person, account and envelope as the member sees them; an account hidden from them stays out. */
  private async present<T extends LoanRow>(scope: Scope, loans: T[]) {
    const seen = (id: number | null) => id !== null && scope.level('bank', id) !== 'hidden';
    const accountIds = loans.flatMap((l) => (seen(l.accountId) ? [l.accountId!] : []));
    const envelopeIds = loans.flatMap((l) => (l.envelopeId === null ? [] : [l.envelopeId]));
    const [people, accounts, envelopes] = await Promise.all([
      this.db.query<{ id: number; name: string }>('SELECT id, name FROM users WHERE household_id = $1', [
        scope.householdId,
      ]),
      this.db.query<{ id: number; name: string }>(
        'SELECT id, name FROM bank_accounts WHERE id = ANY($1::bigint[])',
        [accountIds],
      ),
      this.db.query<{ id: number; name: string }>(
        `SELECT e.id, e.name FROM envelopes e WHERE e.id = ANY($1::bigint[]) AND e.household_id = $2
         AND ${seesPersonal('e.user_id', scope.member)}`,
        [envelopeIds, scope.householdId],
      ),
    ]);
    const name = (list: { id: number; name: string }[], id: number | null) =>
      list.find((x) => x.id === id)?.name ?? null;
    return loans.map((l) => {
      const envelope = name(envelopes, l.envelopeId);
      return {
        ...l,
        payerName: typeof l.payer === 'number' ? name(people, l.payer) : null,
        accountId: seen(l.accountId) ? l.accountId : null,
        accountName: seen(l.accountId) ? name(accounts, l.accountId) : null,
        envelopeId: envelope === null ? null : l.envelopeId,
        envelopeName: envelope,
        canChange: scope.allows('loan', l.id, 'write'),
        canUpload: scope.allows('loan', l.id, 'upload'),
      };
    });
  }

  /** A transaction the member sees in full, or 404 like a missing one. */
  private async debit(scope: Scope, txId: number): Promise<Debit & { accountId: number }> {
    const tx = await this.db.one<Debit & { accountId: number }>(
      `SELECT t.id, t.date, t.amount, t.account_id AS "accountId" FROM ${seenTx('$2')} t
       WHERE t.id = $1 AND t.source <> 'personal'`,
      [txId, scope.member.id],
    );
    if (!tx || !scope.allows('bank', tx.accountId, 'full'))
      throw new NotFoundException(problem('loans.noTransaction'));
    return tx;
  }

  /** Installments due within about a month of `around`, with the debits that paid them, as the member sees them. */
  private async paid(scope: Scope, loan: LoanRow, rows: Installment[], around: string): Promise<Paid[]> {
    const near = rows.filter((r) => Math.abs(daysBetween(around, dueDate(r.date, loan.dueDay))) <= 40);
    return this.matched(scope, loan, near, around, around);
  }

  /** `rows` with the debits around `from`–`to` that paid them, as the member sees them. */
  private async matched(
    scope: Scope,
    loan: LoanRow,
    rows: Installment[],
    from: string,
    to: string,
    fallback?: Debit[],
  ): Promise<Paid[]> {
    if (!rows.length) return [];
    const own = loan.accountId !== null && scope.allows('bank', loan.accountId, 'full');
    if (!own && !fallback) return [];
    const [debits, pins, kept] = await Promise.all([
      own
        ? this.db.query<Debit>(
            `SELECT t.id, t.date, t.amount FROM ${seenTx('$1')} t
             WHERE t.account_id = $2 AND t.source <> 'personal' AND t.amount < 0
               AND t.date BETWEEN $3::date - 50 AND $4::date + 50
               AND NOT EXISTS (SELECT 1 FROM loan_payments p WHERE p.tx_id = t.id AND p.loan_id <> $5)`,
            [scope.member.id, loan.accountId, from, to, loan.id],
          )
        : fallback!,
      this.pins(scope, loan.id),
      this.kept(loan.id),
    ]);
    return match(rows, loan.dueDay, debits, pins, kept);
  }

  /** Decisions on a loan's installments; a pin to a transaction the member does not see counts as none made. */
  private async pins(scope: Scope, loanId: number): Promise<Pin[]> {
    const pins = await this.db.query<Pin>(
      'SELECT month, tx_id AS "txId" FROM loan_payments WHERE loan_id = $1',
      [loanId],
    );
    const ids = pins.flatMap((p) => (p.txId === null ? [] : [p.txId]));
    if (!ids.length) return pins;
    const seen = await this.db.query<{ id: number }>(
      `SELECT t.id FROM ${seenTx('$1')} t WHERE t.id = ANY($2::bigint[]) AND t.account_id = ANY($3::bigint[])`,
      [scope.member.id, ids, scope.whole.ids('bank', 'full')],
    );
    return pins.filter((p) => p.txId === null || seen.some((s) => s.id === p.txId));
  }

  /** The loan whose installment a transaction paid: pinned first, else recognised on the loan's account. */
  private async find(scope: Scope, tx: Debit & { accountId: number }, only?: number) {
    const pinned = await this.db.one<{ loanId: number }>(
      'SELECT loan_id AS "loanId" FROM loan_payments WHERE tx_id = $1',
      [tx.id],
    );
    const candidates = pinned
      ? [pinned.loanId]
      : (
          await this.db.query<{ id: number }>(
            'SELECT id FROM loans WHERE account_id = $1 AND id = ANY($2::bigint[]) ORDER BY id',
            [tx.accountId, scope.whole.ids('loan', 'full')],
          )
        ).map((l) => l.id);
    for (const id of candidates) {
      if ((only !== undefined && id !== only) || !scope.allows('loan', id, 'full')) continue;
      const { loan, events } = await this.load(scope, id, 'full');
      const rows = schedule(termsOf(loan), eventsOf(loan, events, today()));
      const paid = pinned
        ? (await this.pinnedRows(scope, loan, rows)).find((p) => p.txId === tx.id)
        : (await this.paid(scope, loan, rows, tx.date)).find((p) => p.txId === tx.id);
      if (paid) return { loan, paid };
    }
    return null;
  }

  /** Every pinned installment of a loan, wherever its transaction is. */
  private async pinnedRows(scope: Scope, loan: LoanRow, rows: Installment[]): Promise<Paid[]> {
    const pins = new Map((await this.pins(scope, loan.id)).map((p) => [p.month, p.txId]));
    const kept = await this.kept(loan.id);
    return rows.flatMap((row) => {
      const due = dueDate(row.date, loan.dueDay);
      const txId = pins.get(monthOf(due));
      return txId === undefined ? [] : [{ row: withBank(row, real(row, kept)), due, txId, pinned: true }];
    });
  }

  /** One installment as the page shows it: its parts, its state and the transaction that paid it. */
  private async describe(scope: Scope, p: Paid, day: string) {
    const tx =
      p.txId === null
        ? null
        : await this.db.one<{ id: number; date: string; amount: number; account: string }>(
            `SELECT t.id, t.date, t.amount, a.name AS account FROM ${seenTx('$2')} t
             JOIN bank_accounts a ON a.id = t.account_id WHERE t.id = $1`,
            [p.txId, scope.member.id],
          );
    return {
      n: p.row.n,
      due: p.due,
      payment: p.row.payment,
      principal: p.row.principal,
      interest: p.row.interest,
      state: stateOf(p, day),
      pinned: p.pinned,
      tx,
    };
  }

  /** A loan's schedule and changes need the whole loan; a balance-only one answers like a missing one. */
  private async load(
    m: Member | Scope,
    id: number,
    need: 'full' | 'write',
  ): Promise<{ loan: LoanTerms & LoanRow; events: EventRow[] }> {
    const scope = 'member' in m ? m : await this.access.scope(m);
    scope.needRow('loan', id, need, tr('loans.noLoan'));
    const loan = await this.db.first<LoanRow>(`SELECT ${LOAN} FROM loans WHERE id = $1`, [id]);
    const events = await this.db.query<EventRow>(
      'SELECT id, type, date, amount, rate, effect FROM loan_events WHERE loan_id = $1 ORDER BY date, id',
      [id],
    );
    return { loan, events };
  }
}
