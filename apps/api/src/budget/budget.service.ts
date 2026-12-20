import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { suggestPattern } from '../bank/engine.js';
import { BankService } from '../bank/bank.service.js';
import { Access, countedParts, countedTx, inPln, type Member, personalRow } from '../common/access.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { Db } from '../db/db.service.js';
import {
  average,
  byPayee,
  type CategorySum,
  compareCategories,
  cushion,
  type DaySum,
  lastMonths,
  type MonthFlow,
  running,
  usualMonths,
} from './engine.js';
import { tr } from '../i18n/texts.js';

export const BudgetQuery = z.object({
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, tr('common.monthFormat'))
    .optional(),
});

const MONTHS_BACK = 12;

/** One month of the household budget, with the rules Transactions and Reports count by. */
@Injectable()
export class BudgetService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly bank: BankService,
  ) {}

  async month(m: Member, asked?: string) {
    const scope = await this.access.scope(m);
    const ids = scope.home();
    const day = today();
    const month = asked ?? day.slice(0, 7);
    const previous = shiftMonth(month, -1);
    const { from, to } = monthRange(month);
    const flowFrom = monthRange(shiftMonth(month, 1 - MONTHS_BACK)).from;
    const period = [ids, from, to, m.id];

    const [days, flow, categories, payees, sources, accounts] = await Promise.all([
      this.db.query<DaySum>(
        `SELECT t.date, sum(-${inPln('t', '$4')}) AS expenses FROM ${countedTx('$4')} t
         WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0 AND ${inPln('t', '$4')} IS NOT NULL
           AND t.date BETWEEN $2 AND $3 GROUP BY t.date`,
        [ids, monthRange(previous).from, to, m.id],
      ),
      this.db.query<MonthFlow>(
        `SELECT to_char(t.date, 'YYYY-MM') AS month,
                coalesce(sum(${inPln('t', '$4')}) FILTER (WHERE t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$4')}) FILTER (WHERE t.amount < 0), 0) AS expenses
         FROM ${countedTx('$4')} t
         WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.date BETWEEN $2 AND $3
         GROUP BY 1 ORDER BY 1`,
        [ids, flowFrom, to, m.id],
      ),
      this.db.query<CategorySum>(
        `SELECT t.category_id AS id, coalesce(c.name, 'Bez kategorii') AS name,
                to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(-t.pln), 0) AS amount
         FROM ${countedParts('$4')} t LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0
           AND t.date BETWEEN $2 AND $3 GROUP BY 1, 2, 3`,
        [ids, monthRange(shiftMonth(month, -3)).from, to, m.id],
      ),
      this.payees(period, '<'),
      this.payees(period, '>'),
      this.bank.accounts(scope),
    ]);

    const before = usualMonths(flow, month);
    const counted = accounts.filter((a) => a.level === 'full' && !a.business && a.balance !== null && a.rate);
    const balance = counted.length
      ? fromGrosze(counted.reduce((s, a) => s + grosze(a.balance! * a.rate!), 0))
      : null;
    const usual = average(before.map((r) => r.expenses));
    const now = flow.find((r) => r.month === month);
    return {
      month,
      /** Last day the numbers cover: today in the current month. */
      day: day < to ? (day < from ? from : day) : to,
      income: now?.income ?? 0,
      expenses: now?.expenses ?? 0,
      saved: fromGrosze(grosze(now?.income ?? 0) - grosze(now?.expenses ?? 0)),
      spending: {
        current: running(
          days.filter((d) => d.date >= from),
          month,
          day < to ? day : to,
        ),
        previous: flow.some((r) => r.month === previous)
          ? running(
              days.filter((d) => d.date < from),
              previous,
            )
          : null,
      },
      /** Average spending of up to 3 months before; null without them. */
      usual,
      usualMonths: before.length,
      balance,
      cushion: cushion(balance, usual),
      flow: lastMonths(flow, month, MONTHS_BACK),
      categories: compareCategories(
        categories,
        month,
        before.map((r) => r.month),
      ),
      payees,
      sources,
    };
  }

  /** Who the money went to (`<`) or came from (`>`), without purchases hidden from the member. */
  private async payees(period: unknown[], sign: '<' | '>') {
    const rows = await this.db.query<{ description: string; counterparty: string; amount: number }>(
      `SELECT t.description, t.counterparty, abs(${inPln('t', '$4')}) AS amount FROM ${countedTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount ${sign} 0 AND ${inPln('t', '$4')} IS NOT NULL
         AND NOT ${personalRow('t')} AND t.date BETWEEN $2 AND $3 ORDER BY t.date, t.id`,
      period,
    );
    return byPayee(
      rows.map((r) => ({
        name: r.counterparty || r.description || tr('budget.noDescription'),
        key: suggestPattern(r.description, r.counterparty),
        amount: r.amount,
      })),
    ).slice(0, 10);
  }
}
