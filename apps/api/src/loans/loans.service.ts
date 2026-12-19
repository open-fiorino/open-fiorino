import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Level, type Member, type Need, type Scope, Writes } from '../common/access.js';
import { Db } from '../db/db.service.js';
import {
  annex,
  type Fee,
  type LoanEvent,
  type LoanTerms,
  plannedRates,
  type RatePlan,
  schedule,
  type Simulation,
  simulate,
  status,
  totals,
} from './engine.js';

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
  rate: b.rateType === 'variable' ? round4(b.indexRate! + b.margin!) : b.rate!,
  fixedUntil: b.rateType === 'periodic' ? b.fixedUntil : null,
  indexName: b.rateType === 'fixed' ? '' : b.indexName,
  indexRate: b.rateType === 'fixed' ? null : b.indexRate,
  margin: b.rateType === 'fixed' ? null : b.margin,
  feeUntil: b.feePercent ? b.feeUntil : null,
});

export const NewLoan = LoanFields.superRefine(loanRules).transform(settle);
export type NewLoan = z.infer<typeof NewLoan>;

const NUMBERS = ['amount', 'months', 'rate', 'indexRate', 'margin', 'grace', 'feePercent', 'homeValue'];
/** The same loan from a query string, for the preview in the form. */
export const LoanQuery = z.preprocess(
  (q) =>
    Object.fromEntries(
      Object.entries(q as Record<string, string>)
        .filter(([, v]) => v !== '')
        .map(([k, v]) => [k, NUMBERS.includes(k) ? Number(v) : v]),
    ),
  NewLoan,
);

export const NewEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overpayment'), date: isoDay, amount: money, effect }),
  z.object({ type: z.literal('rate'), date: isoDay, rate }),
  z.object({ type: z.literal('balance'), date: isoDay, amount: money }),
]);
export type NewEvent = z.infer<typeof NewEvent>;

export const SimulationQuery = z.object({
  amount: z.coerce.number().pipe(money),
  monthly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  effect: effect.default('shorter'),
  from: isoDay.optional(),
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
  fee_percent AS "feePercent", fee_until AS "feeUntil", home_value AS "homeValue"`;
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
];
const today = () => new Date().toISOString().slice(0, 10);
const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
const toEvent = (e: EventRow): LoanEvent =>
  e.type === 'rate'
    ? { type: 'rate', date: e.date, rate: e.rate! }
    : e.type === 'balance'
      ? { type: 'balance', date: e.date, amount: e.amount! }
      : { type: 'overpayment', date: e.date, amount: e.amount!, effect: e.effect! };

type Terms = Omit<NewLoan, 'name' | 'bank' | 'homeValue'>;

/** Index plus margin after the fixed period, or none for a fixed rate. */
export const ratePlan = (l: Terms): RatePlan | null =>
  l.rateType === 'fixed'
    ? null
    : {
        fixedUntil: l.rateType === 'periodic' ? l.fixedUntil : null,
        forecast: round4(l.indexRate! + l.margin!),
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
    return loans.map((loan) => {
      return {
        ...loan,
        ...summary(
          loan,
          events.filter((e) => e.loanId === loan.id),
          day,
        ),
        level: scope.level('loan', loan.id) as Level,
        canChange: scope.allows('loan', loan.id, 'write'),
      };
    });
  }

  /** Installments from `from` to `to` of the loans seen at least by their balance, like the next one on the list. */
  async installments(scope: Scope, from: string, to: string) {
    return (await this.schedules(scope, 'balance')).flatMap((loan) =>
      loan.rows
        .filter((r) => r.date >= from && r.date <= to)
        .map((r) => ({
          loanId: loan.id,
          name: loan.name,
          bank: loan.bank,
          date: r.date,
          payment: r.payment,
          principal: r.principal,
          interest: r.interest,
        })),
    );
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
    return this.db.one<{ id: number }>(
      `INSERT INTO loans (household_id, user_id, ${COLUMNS.join(', ')})
       VALUES ($1, $2, ${COLUMNS.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING id`,
      [m.householdId, m.id, ...values(b)],
    );
  }

  /** Changes the contract; overpayments, rate changes and bank balances stay. */
  @Writes()
  async update(m: Member, id: number, b: NewLoan): Promise<void> {
    (await this.access.scope(m)).needRow('loan', id, 'write', 'Nie ma takiego kredytu.');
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
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const rows = schedule(loan, eventsOf(loan, events, day));
    const base = schedule(
      loan,
      eventsOf(
        loan,
        events.filter((e) => e.type === 'rate'),
        day,
      ),
    );
    const plan = ratePlan(loan);
    return {
      loan,
      events,
      today: day,
      forecast: plan && {
        rate: plan.forecast,
        from: plan.fixedUntil && plan.fixedUntil > day ? plan.fixedUntil : day,
      },
      schedule: rows,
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
    const saved = await this.db.one<{ id: number }>(
      `INSERT INTO loan_events (loan_id, type, date, amount, rate, effect)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [loan.id, row.type, row.date, row.amount, row.rate, row.effect],
    );
    return { id: saved!.id, after };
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

  /** A loan's schedule and changes need the whole loan; a balance-only one answers like a missing one. */
  private async load(
    m: Member,
    id: number,
    need: Exclude<Need, 'balance'>,
  ): Promise<{ loan: LoanTerms & LoanRow; events: EventRow[] }> {
    (await this.access.scope(m)).needRow('loan', id, need, 'Nie ma takiego kredytu.');
    const loan = (await this.db.one<LoanRow>(`SELECT ${LOAN} FROM loans WHERE id = $1`, [id]))!;
    const events = await this.db.query<EventRow>(
      'SELECT id, type, date, amount, rate, effect FROM loan_events WHERE loan_id = $1 ORDER BY date, id',
      [id],
    );
    return { loan, events };
  }
}
