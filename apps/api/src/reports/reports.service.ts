import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  type Account,
  Access,
  countedParts,
  inPln,
  maybeDuplicate,
  type Member,
  type Scope,
  seenTx,
} from '../common/access.js';
import { csv, plMoney } from '../common/csv.js';
import { today } from '../common/dates.js';
import { round } from '../common/money.js';
import { Db } from '../db/db.service.js';
import { InvestmentsService, pnlOf } from '../investments/investments.service.js';
import { LoansService } from '../loans/loans.service.js';
import { SavingsService } from '../savings/savings.service.js';
import {
  type BankHistory,
  type CategoryMonth,
  checkpoints,
  categories,
  flow,
  flowOver,
  lastYear,
  loanYears,
  type MonthSum,
  type NetPoint,
  netWorth,
} from './engine.js';
import { wealthCard, wealthKind } from './share.js';
import { worthOfAll } from '../things/engine.js';
import { ThingsService } from '../things/things.service.js';
import { DepositsService } from '../deposits/deposits.service.js';
import { locale, problem, says, tr } from '../i18n/texts.js';

const COUNTED = `NOT t.transfer AND NOT ${maybeDuplicate('t.id', '$4')}`;

export const TABS = ['wealth', 'flow', 'categories', 'loans', 'year'] as const;
export type Tab = (typeof TABS)[number];

const day = z.iso
  .date(says('reports.dayFormat'))
  .refine((d) => d >= '2000-01-01' && d <= '2100-12-31', says('reports.dayFormat'));
export const ReportQuery = z.object({ day: day.optional() });
export const WealthCardQuery = ReportQuery.extend({
  all: z.enum(['0', '1']).optional(),
  amounts: z.enum(['0', '1']).optional(),
});
export const CsvQuery = z.object({
  day: day.optional(),
  tab: z.enum(TABS, says('reports.pickTab')),
  /** Income and spending of the last 12 months instead of the year. */
  range: z.literal('12m').optional(),
});

const monthName = (key: string) =>
  new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${key}-01T00:00:00Z`),
  );
const pct = (x: number | null) =>
  x === null ? '' : `${String(Math.round(x * 1000) / 10).replace('.', ',')}%`;
const money = (x: number | null) => (x === null ? tr('reports.noData') : plMoney(x));

export type Report = Awaited<ReturnType<ReportsService['report']>>;

/** Accounts of each kind a sum covers. */
interface Cover {
  bank: number[];
  broker: number[];
  loan: number[];
  thing: number[];
  deposit: number[];
}

/** The last day of `year` that is counted: its end, or the asked day in the year that is going on. */
function endOf(year: number, asked: string): string {
  if (year < 2000 || year > Number(asked.slice(0, 4))) {
    throw new BadRequestException(problem('reports.pickYear', { last: asked.slice(0, 4) }));
  }
  return year < Number(asked.slice(0, 4)) ? `${year}-12-31` : asked;
}

/** A year in numbers, from the same data and rules as Dashboard, Transactions, Investments and Loans. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
    private readonly loans: LoansService,
    private readonly savings: SavingsService,
    private readonly things: ThingsService,
    private readonly deposits: DepositsService,
  ) {}

  async report(m: Member, year: number, asked = today()) {
    const end = endOf(year, asked);
    const prevEnd = `${year - 1}-12-31`;
    const scope = await this.access.scope(m);
    const full = scope.home();
    const balanceOnly =
      scope.home('balance').length -
      full.length +
      scope.ids('broker', 'balance').length -
      scope.ids('broker').length +
      scope.ids('loan', 'balance').length -
      scope.ids('loan').length +
      scope.ids('thing', 'balance').length -
      scope.ids('thing').length +
      scope.ids('deposit', 'balance').length -
      scope.ids('deposit').length;

    const [wealth, first, months, cats, years] = await Promise.all([
      this.wealth(m, scope, year, end, {
        bank: full,
        broker: scope.ids('broker'),
        loan: scope.ids('loan'),
        thing: scope.ids('thing'),
        deposit: scope.ids('deposit'),
      }),
      this.db.one<{ date: string | null }>(
        `SELECT min(date) AS date FROM ${seenTx('$2')} WHERE account_id = ANY($1::bigint[])`,
        [full, m.id],
      ),
      this.db.query<MonthSum & { noRate: number; duplicates: number }>(
        `SELECT to_char(t.date, 'YYYY-MM') AS month,
                coalesce(sum(${inPln('t', '$4')}) FILTER (WHERE ${COUNTED} AND t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$4')}) FILTER (WHERE ${COUNTED} AND t.amount < 0), 0) AS expenses,
                count(*) FILTER (WHERE ${COUNTED} AND ${inPln('t', '$4')} IS NULL) AS "noRate",
                count(*) FILTER (WHERE NOT t.transfer AND ${maybeDuplicate('t.id', '$4')}) AS duplicates
         FROM ${seenTx('$4')} t WHERE t.account_id = ANY($1::bigint[]) AND t.date > $2 AND t.date <= $3 GROUP BY 1`,
        [full, `${year - 2}-12-31`, end, m.id],
      ),
      this.db.query<CategoryMonth>(
        `SELECT t.category_id AS "categoryId", coalesce(c.name, 'Bez kategorii') AS name,
                to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(-t.pln), 0) AS expenses
         FROM ${countedParts('$4')} t LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0
           AND t.date > $2 AND t.date <= $3
         GROUP BY 1, 2, 3`,
        [full, `${year - 2}-12-31`, end, m.id],
      ),
      this.years(full, scope.ids('broker'), scope.ids('loan'), asked),
    ]);
    const { accounts, unrated, loans, net, estimate } = wealth;

    const methods = await this.savings.methods(scope.householdId);
    const method = {
      budget: methods.budget,
      ratio: { needs: methods.needs, wants: methods.wants },
      addOns: { jars: methods.jars, payFirst: methods.payFirst, week52: methods.week52 },
      split:
        methods.budget === '503020' ? await this.savings.split(scope, `${year}-01-01`, end, methods) : null,
    };
    const dataStart = first?.date ?? null;
    const present = year === Number(asked.slice(0, 4));
    const rolling = present ? flowOver(lastYear(end), end, dataStart, months) : null;
    const total = net.points.at(-1)!.total;
    const cash = flow(year, end, dataStart, months);
    const hasFlow = cash.months.some((x) => x.income !== null);
    const before = flow(year - 1, prevEnd, dataStart, months);
    const spending = categories(year, end, dataStart, cats);
    const colors = await this.colors(m);
    const loan = loanYears(loans, end);
    const thisYear = loan.years.find((y) => y.year === year) ?? null;

    return {
      year,
      end,
      inProgress: end < `${year}-12-31`,
      years,
      dataStart,
      skipped: {
        balanceOnly,
        otherCurrency: accounts.filter((a) => a.balance !== null && unrated(a)).length,
        noBalance: accounts.filter((a) => a.balance === null).length,
        noRate: months.filter((x) => x.month.startsWith(`${year}-`)).reduce((n, x) => n + x.noRate, 0),
        duplicates: months
          .filter((x) => x.month.startsWith(`${year}-`))
          .reduce((n, x) => n + Number(x.duplicates), 0),
      },
      net: {
        ...net,
        /** The newest quarter of the index a home was carried with at the end; null when no value is an estimate. */
        estimate,
        /** Whether the net wealth card has something to say about these accounts. */
        shareable: wealthKind(net.points) !== null,
      },
      flow: cash,
      /** The last 12 months; only with the present year, as other years end in December. */
      rolling,
      /** What the home could live on; PPK is for retirement, so it stays out as in the savings on the dashboard. */
      runway:
        rolling && total !== null
          ? {
              have: round(total - (await this.ppk(scope))),
              spending: rolling.average?.expenses ?? null,
              months: rolling.average?.months ?? 0,
            }
          : null,
      categories: {
        ...spending,
        rows: spending.rows.map((c) => ({ ...c, color: c.id === null ? null : (colors.get(c.id) ?? null) })),
      },
      loans: { ...loan, year: thisYear },
      method,
      summary: {
        saved: hasFlow ? cash.total.saved : null,
        share: hasFlow ? cash.total.share : null,
        previousShare:
          before.months.length === 12 && before.months.every((x) => x.complete) ? before.total.share : null,
        best: cash.best,
        costliest: cash.costliest,
        typical: cash.average?.expenses ?? null,
        change: net.change,
        gains: net.gains,
        interest: thisYear?.interest ?? null,
      },
    };
  }

  /**
   * Net wealth of one year for a picture to share: its change on the accounts of the person (shared ones when the
   * person's own give nothing), or with `all` on every account seen in full, as Reports count it. Amounts come only
   * with `amounts`; no names of accounts or people.
   */
  async wealthCard(
    m: Member,
    year: number,
    { all = false, amounts = false }: { all?: boolean; amounts?: boolean },
    asked = today(),
  ) {
    const end = endOf(year, asked);
    const scope = await this.access.scope(m);
    const full: Cover = {
      bank: scope.home(),
      broker: scope.ids('broker'),
      loan: scope.ids('loan'),
      thing: scope.ids('thing'),
      deposit: scope.ids('deposit'),
    };
    const pick = (of: (kind: Account) => number[]): Cover => ({
      bank: full.bank.filter((id) => of('bank').includes(id)),
      broker: full.broker.filter((id) => of('broker').includes(id)),
      loan: full.loan.filter((id) => of('loan').includes(id)),
      thing: full.thing.filter((id) => of('thing').includes(id)),
      deposit: full.deposit.filter((id) => of('deposit').includes(id)),
    });
    const count = async (ids: Cover) => (await this.wealth(m, scope, year, end, ids)).net.points;
    const nothing = (points: NetPoint[]) =>
      !points.some((p) => p.total || p.investments || p.debt || p.things);
    let covers: 'all' | 'own' | 'shared' = all ? 'all' : 'own';
    let ids = all ? full : pick((k) => scope.own(k));
    let points = await count(ids);
    if (!all && nothing(points)) {
      covers = 'shared';
      ids = pick((k) => scope.shared(k));
      points = await count(ids);
    }
    const size = (c: Cover) =>
      c.bank.length + c.broker.length + c.loan.length + c.thing.length + c.deposit.length;
    const card = wealthCard(points);
    return {
      covers,
      more: size(full) > size(ids),
      year,
      kind: card?.kind ?? null,
      start: card?.start ?? null,
      end: card?.end ?? null,
      change: card?.change ?? null,
      months: card?.months ?? [],
      invested: card?.invested ?? null,
      perHundred: card?.perHundred ?? null,
      loans: card?.loans ?? false,
      amounts: amounts && card ? card.amounts : null,
    };
  }

  /** Savings, investments, things and loans of the given ones seen in full, at the end of each month of the year. */
  private async wealth(m: Member, scope: Scope, year: number, end: string, ids: Cover) {
    const dates = checkpoints(year, end);
    const [accounts, days, series, schedules, things, index, kept] = await Promise.all([
      this.db.query<{
        id: number;
        name: string;
        currency: string;
        balance: number | null;
        balanceDate: string | null;
      }>(
        `SELECT id, name, currency, balance, balance_date AS "balanceDate"
         FROM bank_accounts WHERE id = ANY($1::bigint[]) ORDER BY id`,
        [ids.bank],
      ),
      this.db.query<{ accountId: number; date: string; amount: number }>(
        `SELECT account_id AS "accountId", date, sum(amount) AS amount FROM ${seenTx('$2')}
         WHERE account_id = ANY($1::bigint[]) GROUP BY account_id, date ORDER BY date`,
        [ids.bank, m.id],
      ),
      this.investments.seriesOf(scope, ids.broker, {}),
      this.loans.schedules(scope),
      this.things.counted(ids.thing),
      this.things.index(),
      this.deposits.worth(ids.deposit, dates),
    ]);
    const onDeposits = new Map(dates.map((d, i) => [d, kept[i]!]));
    const loans = schedules.filter((l) => ids.loan.includes(l.id));
    const rates = await this.monthEndRates(
      accounts.filter((a) => a.currency !== 'PLN' && a.balance !== null).map((a) => a.currency),
      checkpoints(year, end),
    );
    const unrated = (a: { currency: string }) =>
      a.currency !== 'PLN' && !Object.values(rates.get(a.currency) ?? {}).some((r) => r !== null);
    const history: BankHistory[] = accounts
      .filter((a) => a.balance !== null && !unrated(a))
      .map((a) => ({
        id: a.id,
        name: a.name,
        balance: a.balance!,
        balanceDate: a.balanceDate!,
        days: days.filter((d) => d.accountId === a.id),
        ...(a.currency !== 'PLN' && { rates: rates.get(a.currency) }),
      }));
    const points = series.dates.map((date, i) => ({
      date,
      value: series.value[i],
      pnl: pnlOf(
        {
          date,
          value: series.value[i],
          cost: series.cost[i],
          realized: series.realized[i],
          income: series.income[i],
          bought: series.bought[i],
          stated: series.stated[i],
        },
        'total',
      ),
    }));
    const held = (day: string) => worthOfAll(things, index, day).value;
    return {
      accounts,
      unrated,
      loans,
      net: netWorth(year, end, history, points, loans, held, (day) => onDeposits.get(day) ?? 0),
      estimate: worthOfAll(things, index, end).estimate,
    };
  }

  /** The colour of the envelope of every category that has one. */
  private async colors(m: Member) {
    const rows = await this.db.query<{ id: number; color: number }>(
      `SELECT c.id, coalesce(e.color, 0) AS color FROM categories c
       LEFT JOIN envelope_categories ec ON ec.category_id = c.id LEFT JOIN envelopes e ON e.id = ec.envelope_id
       WHERE c.household_id = $1 AND (e.id IS NOT NULL OR c.key = 'fixed')`,
      [m.householdId],
    );
    return new Map(rows.map((r) => [r.id, r.color]));
  }

  /** What PPK accounts seen in full are worth. */
  private async ppk(scope: Scope): Promise<number> {
    const accounts = await this.investments.accounts(scope);
    if (!this.investments.pick(scope, accounts, { type: 'ppk' }).length) return 0;
    return (await this.investments.series(scope, { type: 'ppk' })).value.at(-1) ?? 0;
  }

  /** NBP rates (PLN per unit) of each currency on each day, the latest table on or before it. */
  private async monthEndRates(currencies: string[], dates: string[]) {
    const out = new Map<string, Record<string, number | null>>();
    if (!currencies.length) return out;
    const rows = await this.db.query<{ currency: string; date: string; rate: number | null }>(
      `SELECT c AS currency, to_char(d, 'YYYY-MM-DD') AS date, fx_rate(c::bpchar, d) AS rate
       FROM unnest($1::text[]) c, unnest($2::date[]) d`,
      [[...new Set(currencies)], dates],
    );
    for (const r of rows) out.set(r.currency, { ...out.get(r.currency), [r.date]: r.rate });
    return out;
  }

  /** Years with any data seen in full, and the asked day's year; newest first. */
  private async years(bank: number[], broker: number[], loans: number[], asked: string): Promise<number[]> {
    const row = await this.db.one<{ first: number | null }>(
      `SELECT extract(year FROM least(
         (SELECT min(date) FROM bank_tx WHERE account_id = ANY($1::bigint[])),
         (SELECT min(time)::date FROM broker_ops WHERE account_id = ANY($2::bigint[])),
         (SELECT min(first_due) FROM loans WHERE id = ANY($3::bigint[]))))::int AS first`,
      [bank, broker, loans],
    );
    const last = Number(asked.slice(0, 4));
    const first = Math.max(2000, Math.min(row?.first ?? last, last));
    return Array.from({ length: last - first + 1 }, (_, i) => last - i);
  }

  async csv(m: Member, year: number, tab: Tab, asked?: string, range?: '12m'): Promise<string> {
    const r = await this.report(m, year, asked);
    const rolling = tab === 'flow' && range ? r.rolling : null;
    const cash = rolling ?? r.flow;
    const head = rolling
      ? [tr('reports.lastTwelve'), tr('reports.asOf', { end: r.end })]
      : [
          tr('reports.title', { year }),
          r.inProgress ? tr('reports.asOf', { end: r.end }) : tr('reports.wholeYear'),
        ];
    const lines: (string | number)[][] = [head, []];
    if (tab === 'wealth') {
      lines.push([
        tr('reports.periodEnd'),
        tr('reports.cash'),
        tr('reports.ofWhichDeposits'),
        tr('reports.investments'),
        tr('reports.total'),
        tr('reports.change'),
        tr('reports.ofWhichSaved'),
        tr('reports.ofWhichGains'),
      ]);
      for (const q of r.net.quarters) {
        const opt = (x: number | null) => (x === null ? '' : plMoney(x));
        lines.push([
          q.date,
          plMoney(q.bank),
          plMoney(q.deposits),
          plMoney(q.investments),
          plMoney(q.total),
          opt(q.change),
          opt(q.saved),
          opt(q.gains),
        ]);
      }
      if (r.net.change !== null) {
        lines.push([
          tr('reports.totalSince', { start: r.net.start }),
          '',
          '',
          '',
          '',
          plMoney(r.net.change),
          plMoney(r.net.saved!),
          plMoney(r.net.gains!),
        ]);
      }
      lines.push(
        [],
        [
          tr('reports.monthEnd'),
          tr('reports.cash'),
          tr('reports.ofWhichDeposits'),
          tr('reports.investments'),
          tr('reports.total'),
          tr('reports.things'),
          tr('reports.debts'),
          tr('reports.netWealth'),
        ],
      );
      for (const p of r.net.points)
        lines.push([
          p.date,
          money(p.bank),
          plMoney(p.deposits),
          plMoney(p.investments),
          money(p.total),
          plMoney(p.things),
          plMoney(p.debt),
          money(p.net),
        ]);
      if (r.net.estimate)
        lines.push(
          [],
          [
            tr('reports.thingsEstimate', {
              year: r.net.estimate.slice(0, 4),
              quarter: r.net.estimate.slice(6),
            }),
          ],
        );
    } else if (tab === 'flow') {
      lines.push([
        tr('reports.month'),
        tr('reports.income'),
        tr('reports.spending'),
        tr('reports.saved'),
        tr('reports.savedShare'),
        tr('reports.notes'),
      ]);
      for (const x of cash.months) {
        lines.push([
          monthName(x.month),
          money(x.income),
          money(x.expenses),
          money(x.saved),
          pct(x.share),
          x.inProgress ? tr('reports.monthInProgressInline') : '',
        ]);
      }
      const t = cash.total;
      lines.push([
        tr('reports.total'),
        plMoney(t.income),
        plMoney(t.expenses),
        plMoney(t.saved),
        pct(t.share),
        '',
      ]);
      const a = cash.average;
      if (a) {
        lines.push([
          tr('reports.averageOf', { from: monthName(a.from), to: monthName(a.to) }),
          plMoney(a.income),
          plMoney(a.expenses),
          plMoney(a.saved),
          pct(a.share),
          '',
        ]);
      }
    } else if (tab === 'categories') {
      const c = r.categories;
      lines.push([
        tr('reports.category'),
        tr('reports.averageMonthly'),
        tr('reports.averageIn', { year: year - 1 }),
        tr('reports.change'),
        tr('reports.monthInProgress'),
      ]);
      for (const x of [...c.rows, c.total]) {
        lines.push([
          x.name,
          plMoney(x.average),
          money(x.previous),
          pct(x.change),
          x.current === null ? '' : plMoney(x.current),
        ]);
      }
    } else if (tab === 'loans') {
      lines.push([
        tr('reports.year'),
        tr('reports.installmentCount'),
        tr('reports.installmentsTotal'),
        tr('reports.interest'),
        tr('reports.principal'),
        tr('reports.overpayments'),
      ]);
      for (const y of r.loans.years) {
        lines.push([
          y.year,
          y.count,
          plMoney(y.paid),
          plMoney(y.interest),
          plMoney(y.principal),
          plMoney(y.overpayment),
        ]);
      }
      const t = r.loans.total;
      lines.push([
        tr('reports.total'),
        t.count,
        plMoney(t.paid),
        plMoney(t.interest),
        plMoney(t.principal),
        plMoney(t.overpayment),
      ]);
    } else {
      const s = r.summary;
      lines.push(
        [tr('reports.item'), tr('reports.value')],
        [tr('reports.saved'), money(s.saved)],
        [tr('reports.savedShare'), pct(s.share)],
        [tr('reports.savedShareIn', { year: year - 1 }), pct(s.previousShare)],
        [tr('reports.bestMonth'), s.best ? `${monthName(s.best.month)}: ${plMoney(s.best.saved)}` : ''],
        [
          tr('reports.costliestMonth'),
          s.costliest ? `${monthName(s.costliest.month)}: ${plMoney(s.costliest.expenses)}` : '',
        ],
        [tr('reports.usuallySpent'), money(s.typical)],
        [tr('reports.wealthChange'), money(s.change)],
        [tr('reports.investmentGains'), money(s.gains)],
        [tr('reports.loanInterest'), money(s.interest)],
      );
    }
    return csv(lines);
  }
}
