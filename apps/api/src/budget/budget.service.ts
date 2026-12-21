import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { suggestPattern } from '../bank/engine.js';
import { BankService } from '../bank/bank.service.js';
import {
  Access,
  countedParts,
  countedTx,
  inPln,
  type Member,
  personalRow,
  type Scope,
  seenTx,
} from '../common/access.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { Db } from '../db/db.service.js';
import { STARTING_CATEGORIES } from '../bank/engine.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { JoiningService } from '../envelopes/joining.service.js';
import { FIXED_COLOR, STARTING_ENVELOPES } from '../envelopes/starting.js';
import {
  average,
  byPayee,
  compareGroups,
  type Group,
  type GroupSum,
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
    private readonly envelopes: EnvelopesService,
    private readonly joining: JoiningService,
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

    const [days, flow, groups, payees, sources, accounts] = await Promise.all([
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
      this.groups(scope, month),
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
      /** Where the spending went, by envelope: fixed payments, envelopes, what is in none, purchases hidden from the person. */
      groups: compareGroups(
        groups.sums,
        groups.order,
        month,
        before.map((r) => r.month),
      ),
      /** Money given to jars in the month; it is not spending. */
      jars: groups.jars,
      payees,
      sources,
    };
  }

  /** Spending of the month and of three before it by envelope, with the shops of this one. */
  private async groups(scope: Scope, month: string) {
    const first = shiftMonth(month, -3);
    const [places, view, categories] = await Promise.all([
      this.envelopes.places(this.db, scope, month, first),
      this.envelopes.month(scope, month),
      this.db.query<{ id: number; name: string; key: string | null }>(
        'SELECT id, name, key FROM categories WHERE household_id = $1 ORDER BY id',
        [scope.householdId],
      ),
    ]);
    const parts = await this.db.query<{
      month: string;
      categoryId: number | null;
      hidden: boolean;
      amount: number;
      name: string | null;
      description: string;
      counterparty: string;
    }>(
      `SELECT to_char(p.date, 'YYYY-MM') AS month, p.category_id AS "categoryId", p.hidden_by IS NOT NULL AS hidden,
              -p.pln AS amount, coalesce(t.description, '') AS description, coalesce(t.counterparty, '') AS counterparty
       FROM ${countedParts('$4')} p LEFT JOIN ${seenTx('$4')} t ON t.id = p.tx_id AND p.hidden_by IS NULL
       WHERE p.account_id = ANY($1::bigint[]) AND NOT p.transfer AND p.amount < 0 AND p.pln IS NOT NULL
         AND p.date BETWEEN $2 AND $3 AND p.tx_id <> ALL ($5::bigint[])`,
      [scope.home(), monthRange(first).from, monthRange(month).to, scope.member.id, places.claimed],
    );

    // Without envelopes the categories themselves, in the colours their envelopes would have.
    const byCategory = !places.rows.length;
    const order: Group[] = [
      { id: 'fixed', envelopeId: null, name: STARTING_CATEGORIES.fixed, color: FIXED_COLOR },
      ...(byCategory
        ? categories
            .filter((c) => c.id !== places.fixed)
            .map((c, i) => ({
              id: `category:${c.id}`,
              envelopeId: null,
              name: c.name,
              color: STARTING_ENVELOPES.find((e) => e.key === this.joining.target(c))?.color ?? 1 + (i % 7),
            }))
        : places.rows.map((r) => ({
            id: `envelope:${r.id}`,
            envelopeId: r.id,
            name: r.name,
            color: r.color,
          }))),
      {
        id: 'none',
        envelopeId: null,
        name: byCategory ? tr('budget.noCategory') : tr('budget.noEnvelope'),
        color: null,
      },
      { id: 'personal', envelopeId: null, name: tr('budget.personal'), color: null },
    ];
    const placeOf = (p: { hidden: boolean; categoryId: number | null }) => {
      if (p.hidden) return 'personal';
      if (p.categoryId === null) return 'none';
      if (p.categoryId === places.fixed) return 'fixed';
      if (byCategory) return `category:${p.categoryId}`;
      const envelope = places.envelopeOf.get(p.categoryId);
      return envelope === undefined ? 'none' : `envelope:${envelope}`;
    };
    const sums: GroupSum[] = [
      ...parts.map((p) => ({
        group: placeOf(p),
        month: p.month,
        amount: p.amount,
        name: p.counterparty || p.description || tr('budget.noDescription'),
        key: suggestPattern(p.description, p.counterparty),
      })),
      ...places.payments
        .filter((p) => p.paid)
        .map((p) => ({
          group: 'fixed',
          month: p.month,
          amount: fromGrosze(p.amount),
          name: p.name,
          key: p.name,
        })),
    ];
    return { sums, order, jars: fromGrosze(view.jars.reduce((s, j) => s + grosze(j.savedThisMonth), 0)) };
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
