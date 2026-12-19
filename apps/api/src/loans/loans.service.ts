import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  type Level,
  type Member,
  type Need,
  type Scope,
  seenTx,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { addDays, daysBetween, today } from '../common/dates.js';
import { round } from '../common/money.js';
import { Db } from '../db/db.service.js';
import {
  annex,
  type Fee,
  type Installment,
  type LoanEvent,
  type LoanTerms,
  overpaymentEffect,
  plannedRates,
  type RatePlan,
  schedule,
  type Simulation,
  simulate,
  status,
  totals,
} from './engine.js';
import { type Debit, dueDate, match, monthOf, type Paid, type Pin, stateOf, thisMonth } from './payments.js';
import { payoff } from './payoff.js';

const isoDay = z.iso.date('Podaj datę');
const money = z
  .number({ error: 'Podaj kwotę' })
  .positive('Kwota musi być większa od zera')
  .max(1e9, 'To za duża kwota');
const rate = z
  .number({ error: 'Podaj oprocentowanie' })
  .min(0, 'Oprocentowanie nie może być ujemne')
  .max(100, 'Podaj oprocentowanie w procentach');
const effect = z.enum(['shorter', 'lower'], { error: 'Wybierz skutek nadpłaty' });

const optional = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? null);

const LoanFields = z.object({
  name: z.string({ error: 'Podaj nazwę' }).trim().min(1, 'Podaj nazwę').max(60),
  bank: z.string().trim().max(60).default(''),
  amount: money,
  firstDue: isoDay.refine((d) => d >= '1990-01-01' && d <= '2100-12-31', 'Podaj datę pierwszej raty'),
  months: z
    .number({ error: 'Podaj liczbę rat' })
    .int('Liczba rat musi być całkowita')
    .min(1, 'Podaj liczbę rat')
    .max(600, 'Najwyżej 600 rat'),
  rate: optional(rate),
  kind: z.enum(['equal', 'decreasing'], { error: 'Wybierz rodzaj rat' }),
  rateType: z
    .enum(['fixed', 'periodic', 'variable'], { error: 'Wybierz rodzaj oprocentowania' })
    .default('fixed'),
  fixedUntil: optional(isoDay),
  indexName: z.string().trim().max(30).default(''),
  indexRate: optional(
    z
      .number({ error: 'Podaj wartość wskaźnika' })
      .min(-10, 'Podaj wskaźnik w procentach')
      .max(100, 'Podaj wskaźnik w procentach'),
  ),
  margin: optional(
    z
      .number({ error: 'Podaj marżę' })
      .min(0, 'Marża nie może być ujemna')
      .max(100, 'Podaj marżę w procentach'),
  ),
  grace: z
    .number({ error: 'Podaj liczbę miesięcy' })
    .int('Liczba miesięcy musi być całkowita')
    .min(0, 'Karencja nie może być ujemna')
    .max(599)
    .default(0),
  feePercent: optional(
    z.number({ error: 'Podaj opłatę' }).min(0, 'Opłata nie może być ujemna').max(10, 'Najwyżej 10%'),
  ),
  feeUntil: optional(isoDay),
  homeValue: optional(money),
  payer: z
    .union([z.number().int().positive(), z.literal('joint')], { error: 'Wybierz, kto spłaca' })
    .nullish()
    .transform((v) => v ?? null),
  accountId: optional(z.number().int().positive()),
  dueDay: optional(
    z
      .number({ error: 'Podaj dzień miesiąca' })
      .int('Podaj dzień od 1 do 31')
      .min(1, 'Podaj dzień od 1 do 31')
      .max(31, 'Podaj dzień od 1 do 31'),
  ),
  envelopeId: optional(z.number().int().positive()),
});

const loanRules = (b: z.infer<typeof LoanFields>, ctx: z.RefinementCtx) => {
  const need = (ok: boolean, path: string, message: string) => {
    if (!ok) ctx.addIssue({ code: 'custom', path: [path], message });
  };
  need(b.rateType === 'variable' || b.rate !== null, 'rate', 'Podaj oprocentowanie');
  if (b.rateType !== 'fixed') {
    need(b.indexRate !== null, 'indexRate', 'Podaj wartość wskaźnika');
    need(b.margin !== null, 'margin', 'Podaj marżę banku');
  }
  if (b.rateType === 'periodic') {
    need(b.fixedUntil !== null, 'fixedUntil', 'Podaj, do kiedy stopa jest stała');
    need(
      !b.fixedUntil || b.fixedUntil >= b.firstDue,
      'fixedUntil',
      'Stała stopa kończy się przed pierwszą ratą',
    );
  }
  need(b.grace < b.months, 'grace', 'Karencja musi być krótsza niż cały kredyt');
};

/** Without a fixed period the rate is the index plus the margin from the start. */
const settle = (b: z.infer<typeof LoanFields>) => ({
  ...b,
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
  'feePercent',
  'homeValue',
  'accountId',
  'dueDay',
  'envelopeId',
];
const numeric = (k: string, v: string) => NUMBERS.includes(k) || (k === 'payer' && v !== 'joint');
/** The same loan from a query string, for the preview in the form. */
export const LoanQuery = z.preprocess(
  (q) =>
    Object.fromEntries(
      Object.entries(q as Record<string, string>)
        .filter(([, v]) => v !== '')
        .map(([k, v]) => [k, numeric(k, v) ? Number(v) : v]),
    ),
  NewLoan,
);

export const NewEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overpayment'), date: isoDay, amount: money, effect }),
  z.object({ type: z.literal('rate'), date: isoDay, rate }),
  z.object({ type: z.literal('balance'), date: isoDay, amount: money }),
]);
export type NewEvent = z.infer<typeof NewEvent>;

export const PinPayment = z.object({ txId: z.number({ error: 'Wybierz transakcję' }).int().positive() });
export type PinPayment = z.infer<typeof PinPayment>;

export const SimulationQuery = z.object({
  amount: z.coerce.number().pipe(money),
  monthly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  effect: effect.default('shorter'),
  from: isoDay.optional(),
});

export const PayoffQuery = z.object({
  extra: z.coerce
    .number({ error: 'Podaj kwotę' })
    .min(0, 'Kwota nie może być ujemna')
    .max(1e6, 'To za duża kwota')
    .default(0),
});
export const AnnexQuery = z.object({
  cost: z.coerce
    .number({ error: 'Podaj koszt aneksu' })
    .min(0, 'Koszt nie może być ujemny')
    .max(1e7, 'To za duża kwota'),
  rate: z.coerce.number().pipe(rate),
  months: z.coerce
    .number({ error: 'Podaj liczbę miesięcy' })
    .int('Liczba miesięcy musi być całkowita')
    .min(1, 'Podaj liczbę miesięcy')
    .max(600, 'Najwyżej 600 miesięcy'),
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
];
const toEvent = (e: EventRow): LoanEvent =>
  e.type === 'rate'
    ? { type: 'rate', date: e.date, rate: e.rate! }
    : e.type === 'balance'
      ? { type: 'balance', date: e.date, amount: e.amount! }
      : { type: 'overpayment', date: e.date, amount: e.amount!, effect: e.effect! };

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
  const rows = schedule(l, eventsOf(l, events, day));
  const s = status(l, rows, day);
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

  /** Loans seen at least by their balance: the summary of each, its changes only on the loan's page. */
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
      return {
        ...loan,
        ...summary(
          loan,
          events.filter((e) => e.loanId === loan.id),
          day,
        ),
        level: scope.level('loan', loan.id) as Level,
      };
    });
  }

  /** Installments from `from` to `to` of the loans seen at least by their balance, like the next one on the list. */
  /** `debits` stand in for the loan's account when the member does not see one on the loan. */
  async installments(scope: Scope, from: string, to: string, debits: Debit[] = []) {
    const loans = await this.schedules(scope, 'balance');
    const found = await Promise.all(
      loans.map(async (loan) => {
        const rows = loan.rows.filter((r) => {
          const due = dueDate(r.date, loan.dueDay);
          return due >= addDays(from, -40) && due <= addDays(to, 40);
        });
        return (await this.matched(scope, loan, rows, from, to, debits))
          .filter((p) => p.due >= from && p.due <= to)
          .map((p) => ({
            loanId: loan.id,
            name: loan.name,
            bank: loan.bank,
            date: p.due,
            payment: p.row.payment,
            principal: p.row.principal,
            interest: p.row.interest,
            txId: p.txId,
          }));
      }),
    );
    return found.flat();
  }

  /** The loans together: as they go now, and with `extra` a month by the highest rate or the smallest balance. */
  async payoff(m: Member, extra: number) {
    const scope = await this.access.scope(m);
    const day = today();
    const loans = (await this.schedules(scope, 'balance')).map((l) => ({
      loan: l,
      now: status(l, l.rows, day),
      left: l.rows.filter((r) => r.date > day),
    }));
    const open = loans.filter((l) => l.now.balance > 0 && l.left.length);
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
      now: payoff(debts),
      avalanche: payoff(debts, extra, 'avalanche'),
      snowball: payoff(debts, extra, 'snowball'),
    };
  }

  /** Schedules of the loans seen in full (or at least by `need`), built like on the loan's page. */
  async schedules(scope: Scope, need: Exclude<Need, 'write'> = 'full') {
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
    return loans.map((loan) => ({
      ...loan,
      rows: schedule(
        loan,
        eventsOf(
          loan,
          events.filter((e) => e.loanId === loan.id),
          day,
        ),
      ),
    }));
  }

  @Writes()
  async create(m: Member, b: NewLoan) {
    await this.checkLinks(await this.access.scope(m), b, null);
    return this.db.one<{ id: number }>(
      `INSERT INTO loans (household_id, user_id, ${COLUMNS.join(', ')})
       VALUES ($1, $2, ${COLUMNS.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING id`,
      [m.householdId, m.id, ...values(b)],
    );
  }

  /** Changes the contract; overpayments, rate changes and bank balances stay. */
  @Writes()
  async update(m: Member, id: number, b: NewLoan): Promise<void> {
    const scope = await this.access.scope(m);
    scope.needRow('loan', id, 'write', 'Nie ma takiego kredytu.');
    const saved = await this.db.one<{ accountId: number | null }>(
      'SELECT account_id AS "accountId" FROM loans WHERE id = $1',
      [id],
    );
    b = await this.checkLinks(scope, b, saved?.accountId ?? null);
    await this.db.query(
      `UPDATE loans SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
      [id, ...values(b)],
    );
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
    const rows = schedule(loan, all);
    const due = thisMonth(await this.paid(scope, row, rows, day), day);
    const base = schedule(
      loan,
      eventsOf(
        loan,
        events.filter((e) => e.type === 'rate'),
        day,
      ),
    );
    const plan = ratePlan(loan);
    const own = all.slice(all.length - events.length);
    return {
      loan,
      events: events.map((e, i) => ({
        ...e,
        result: e.type === 'overpayment' ? overpaymentEffect(loan, all, own[i]) : null,
      })),
      today: day,
      forecast: plan && {
        rate: plan.forecast,
        from: plan.fixedUntil && plan.fixedUntil > day ? plan.fixedUntil : day,
      },
      schedule: rows,
      installment: due && (await this.describe(scope, due, day)),
      status: status(loan, rows, day),
      totals: totals(rows),
      withoutOverpayments: events.some((e) => e.type === 'overpayment')
        ? { totals: totals(base), dates: base.map((r) => r.date), balance: base.map((r) => r.balance) }
        : null,
    };
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('loan', id, 'write');
    await this.db.query('DELETE FROM loans WHERE id = $1', [id]);
  }

  /** Records a change; `dryRun` only checks it. Either way says how the loan looks with it. */
  @Writes()
  async addEvent(m: Member, id: number, e: NewEvent, dryRun = false) {
    const { loan, events } = await this.load(m, id, 'write');
    if (e.type === 'balance') {
      if (e.date < loan.firstDue)
        throw new BadRequestException('Podaj saldo z dnia pierwszej raty albo późniejsze.');
      if (e.date > today()) throw new BadRequestException('Podaj saldo, które bank już pokazuje.');
    }
    if (e.type === 'overpayment') {
      const rows = schedule(loan, eventsOf(loan, events, today()));
      if (e.date < loan.firstDue) {
        throw new BadRequestException('Nadpłata przed pierwszą ratą zmienia kwotę kredytu. Popraw kwotę.');
      }
      if (e.date > today()) {
        throw new BadRequestException('Zapisz nadpłatę po jej wpłacie. Przyszłą policz w kalkulatorze.');
      }
      if (rows.length && e.date >= rows[rows.length - 1].date) {
        throw new BadRequestException('Tego dnia kredyt był już spłacony.');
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
    (await this.access.scope(m)).needRow('loan', id, 'write', 'Nie ma takiej zmiany.');
    const gone = await this.db.query('DELETE FROM loan_events WHERE id = $1 AND loan_id = $2 RETURNING id', [
      eventId,
      id,
    ]);
    if (!gone.length) throw new NotFoundException('Nie ma takiej zmiany.');
  }

  async simulate(m: Member, id: number, s: Omit<Simulation, 'from'> & { from?: string }) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const from = [day, loan.firstDue, s.from ?? ''].reduce((a, b) => (b > a ? b : a));
    return simulate(loan, eventsOf(loan, events, day), { ...s, from }, feeOf(loan));
  }

  async annex(m: Member, id: number, a: z.infer<typeof AnnexQuery>) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const r = annex(loan, eventsOf(loan, events, day), { ...a, from: day });
    if (!r) throw new BadRequestException('Kredyt jest już spłacony, nie ma czego zmieniać.');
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
    return { people, accounts, envelopes };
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
    if (tx.amount >= 0) throw new BadRequestException('Ratą może być tylko wydatek.');
    const rows = schedule(loan, eventsOf(loan, events, today()));
    const near = rows
      .map((r) => dueDate(r.date, loan.dueDay))
      .sort((a, b) => Math.abs(daysBetween(tx.date, a)) - Math.abs(daysBetween(tx.date, b)))[0];
    if (!near || Math.abs(daysBetween(tx.date, near)) > 31)
      throw new BadRequestException('Kredyt nie ma raty blisko daty tej transakcji.');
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
    scope.needRow('loan', id, 'write', 'Nie ma takiego kredytu.');
    const found = await this.find(scope, await this.debit(scope, txId), id);
    if (!found) throw new NotFoundException('Ta transakcja nie jest ratą tego kredytu.');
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
      if (!person) throw new BadRequestException('Wybierz osobę z domu, która spłaca kredyt.');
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
      if (!envelope) throw new NotFoundException('Nie ma takiej koperty.');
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
      throw new NotFoundException('Nie ma takiej transakcji.');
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
    const [debits, pins] = await Promise.all([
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
    ]);
    return match(rows, loan.dueDay, debits, pins);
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
      const rows = schedule(loan, eventsOf(loan, events, today()));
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
    return rows.flatMap((row) => {
      const due = dueDate(row.date, loan.dueDay);
      const txId = pins.get(monthOf(due));
      return txId === undefined ? [] : [{ row, due, txId, pinned: true }];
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
    need: Exclude<Need, 'balance'>,
  ): Promise<{ loan: LoanTerms & LoanRow; events: EventRow[] }> {
    const scope = 'member' in m ? m : await this.access.scope(m);
    scope.needRow('loan', id, need, 'Nie ma takiego kredytu.');
    const loan = await this.db.first<LoanRow>(`SELECT ${LOAN} FROM loans WHERE id = $1`, [id]);
    const events = await this.db.query<EventRow>(
      'SELECT id, type, date, amount, rate, effect FROM loan_events WHERE loan_id = $1 ORDER BY date, id',
      [id],
    );
    return { loan, events };
  }
}
