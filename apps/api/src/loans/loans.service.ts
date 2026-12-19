import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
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
  constructor(private readonly db: Db) {}

  async list(userId: number) {
    const loans = await this.db.query<LoanRow>(
      `SELECT ${LOAN} FROM loans WHERE user_id = $1 ORDER BY created_at, id`,
      [userId],
    );
    const events = await this.db.query<EventRow & { loanId: number }>(
      `SELECT e.id, e.loan_id AS "loanId", e.type, e.date, e.amount, e.rate, e.effect
       FROM loan_events e JOIN loans l ON l.id = e.loan_id WHERE l.user_id = $1`,
      [userId],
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
      };
    });
  }

  async create(userId: number, b: NewLoan) {
    return this.db.one<{ id: number }>(
      `INSERT INTO loans (user_id, name, bank, amount, first_due, months, rate, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [userId, b.name, b.bank, b.amount, b.firstDue, b.months, b.rate, b.kind],
    );
  }

  async details(userId: number, id: number) {
    const { loan, events } = await this.load(userId, id);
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

  async remove(userId: number, id: number): Promise<void> {
    const gone = await this.db.query('DELETE FROM loans WHERE id = $1 AND user_id = $2 RETURNING id', [
      id,
      userId,
    ]);
    if (!gone.length) throw new NotFoundException('Nie ma takiego kredytu.');
  }

  async addEvent(userId: number, id: number, e: NewEvent) {
    const { loan, events } = await this.load(userId, id);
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

  async removeEvent(userId: number, id: number, eventId: number): Promise<void> {
    const gone = await this.db.query(
      `DELETE FROM loan_events e USING loans l
       WHERE e.id = $1 AND e.loan_id = $2 AND l.id = e.loan_id AND l.user_id = $3 RETURNING e.id`,
      [eventId, id, userId],
    );
    if (!gone.length) throw new NotFoundException('Nie ma takiej zmiany.');
  }

  async simulate(userId: number, id: number, s: Omit<Simulation, 'from'>) {
    const { loan, events } = await this.load(userId, id);
    const day = today();
    return simulate(loan, events.map(toEvent), { ...s, from: day > loan.firstDue ? day : loan.firstDue });
  }

  private async load(userId: number, id: number): Promise<{ loan: LoanTerms & LoanRow; events: EventRow[] }> {
    const loan = await this.db.one<LoanRow>(`SELECT ${LOAN} FROM loans WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    if (!loan) throw new NotFoundException('Nie ma takiego kredytu.');
    const events = await this.db.query<EventRow>(
      'SELECT id, type, date, amount, rate, effect FROM loan_events WHERE loan_id = $1 ORDER BY date, id',
      [id],
    );
    return { loan, events };
  }
}
