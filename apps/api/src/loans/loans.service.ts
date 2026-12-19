import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Level, type Member, type Need, type Scope } from '../common/access.js';
import { Db } from '../db/db.service.js';
import {
  type LoanEvent,
  type LoanTerms,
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

export const NewLoan = z.object({
  name: z.string({ error: 'Podaj nazwę' }).trim().min(1, 'Podaj nazwę').max(60),
  bank: z.string().trim().max(60).default(''),
  amount: money,
  firstDue: isoDay.refine((d) => d >= '1990-01-01' && d <= '2100-12-31', 'Podaj datę pierwszej raty'),
  months: z
    .number({ error: 'Podaj liczbę rat' })
    .int('Liczba rat musi być całkowita')
    .min(1, 'Podaj liczbę rat')
    .max(600, 'Najwyżej 600 rat'),
  rate,
  kind: z.enum(['equal', 'decreasing'], { error: 'Wybierz rodzaj rat' }),
});
export type NewLoan = z.infer<typeof NewLoan>;

export const NewEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overpayment'), date: isoDay, amount: money, effect }),
  z.object({ type: z.literal('rate'), date: isoDay, rate }),
]);
export type NewEvent = z.infer<typeof NewEvent>;

export const SimulationQuery = z.object({
  amount: z.coerce.number().pipe(money),
  monthly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  effect: effect.default('shorter'),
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
}
export interface EventRow {
  id: number;
  type: 'overpayment' | 'rate';
  date: string;
  amount: number | null;
  rate: number | null;
  effect: 'shorter' | 'lower' | null;
}

const LOAN = `id, name, bank, amount, first_due AS "firstDue", months, rate, kind`;
const today = () => new Date().toISOString().slice(0, 10);
const toEvent = (e: EventRow): LoanEvent =>
  e.type === 'rate'
    ? { type: 'rate', date: e.date, rate: e.rate! }
    : { type: 'overpayment', date: e.date, amount: e.amount!, effect: e.effect! };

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
      const rows = schedule(loan, events.filter((e) => e.loanId === loan.id).map(toEvent));
      const s = status(loan, rows, day);
      const due = s.next ?? s.current;
      return {
        ...loan,
        balance: s.balance,
        payment: due?.payment ?? 0,
        principal: due?.principal ?? 0,
        interest: due?.interest ?? 0,
        dueDate: due?.date ?? null,
        paidCount: s.paidCount,
        leftCount: s.leftCount,
        end: s.last?.date ?? null,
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
    return loans.map((loan) => ({
      ...loan,
      rows: schedule(loan, events.filter((e) => e.loanId === loan.id).map(toEvent)),
    }));
  }

  async create(m: Member, b: NewLoan) {
    return this.db.one<{ id: number }>(
      `INSERT INTO loans (household_id, user_id, name, bank, amount, first_due, months, rate, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [m.householdId, m.id, b.name, b.bank, b.amount, b.firstDue, b.months, b.rate, b.kind],
    );
  }

  async details(m: Member, id: number) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    const rows = schedule(loan, events.map(toEvent));
    const base = schedule(loan, events.filter((e) => e.type === 'rate').map(toEvent));
    return {
      loan,
      events,
      today: day,
      schedule: rows,
      status: status(loan, rows, day),
      totals: totals(rows),
      withoutOverpayments: events.some((e) => e.type === 'overpayment')
        ? { totals: totals(base), dates: base.map((r) => r.date), balance: base.map((r) => r.balance) }
        : null,
    };
  }

  async remove(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('loan', id, 'write');
    await this.db.query('DELETE FROM loans WHERE id = $1', [id]);
  }

  async addEvent(m: Member, id: number, e: NewEvent) {
    const { loan, events } = await this.load(m, id, 'write');
    if (e.type === 'overpayment') {
      const rows = schedule(loan, events.map(toEvent));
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
    return this.db.one<{ id: number }>(
      `INSERT INTO loan_events (loan_id, type, date, amount, rate, effect)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        loan.id,
        e.type,
        e.date,
        e.type === 'overpayment' ? e.amount : null,
        e.type === 'rate' ? e.rate : null,
        e.type === 'overpayment' ? e.effect : null,
      ],
    );
  }

  async removeEvent(m: Member, id: number, eventId: number): Promise<void> {
    (await this.access.scope(m)).needRow('loan', id, 'write', 'Nie ma takiej zmiany.');
    const gone = await this.db.query('DELETE FROM loan_events WHERE id = $1 AND loan_id = $2 RETURNING id', [
      eventId,
      id,
    ]);
    if (!gone.length) throw new NotFoundException('Nie ma takiej zmiany.');
  }

  async simulate(m: Member, id: number, s: Omit<Simulation, 'from'>) {
    const { loan, events } = await this.load(m, id, 'full');
    const day = today();
    return simulate(loan, events.map(toEvent), { ...s, from: day > loan.firstDue ? day : loan.firstDue });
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
