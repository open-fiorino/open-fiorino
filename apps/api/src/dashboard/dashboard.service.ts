import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BankService } from '../bank/bank.service.js';
import { BillsService } from '../bills/bills.service.js';
import { Access, countedTx, personalRow, type Member, type Scope } from '../common/access.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { grosze } from '../common/money.js';
import { day } from '../common/zod.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { InvestmentsService } from '../investments/investments.service.js';
import { LoansService } from '../loans/loans.service.js';
import { SavingsService } from '../savings/savings.service.js';
import {
  accountsTrend,
  addedUp,
  ahead,
  investmentsTrend,
  lastDays,
  loansTrend,
  pace,
  savings,
} from './engine.js';

export const DashboardQuery = z.object({
  day: day.optional(),
});

const RECENT = 5;

/** One answer for the dashboard, from the same services as the screens it links to. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: Db,
    private readonly bills: BillsService,
    private readonly envelopes: EnvelopesService,
    private readonly investments: InvestmentsService,
    private readonly loans: LoansService,
    private readonly bank: BankService,
    private readonly access: Access,
    private readonly savings: SavingsService,
  ) {}

  async summary(m: Member, day = today()) {
    const scope = await this.access.scope(m);
    const list = (filters: Record<string, unknown>, pageSize = 1) => ({
      page: 1,
      pageSize,
      sort: '-date',
      filters,
    });
    const thisMonth = day.slice(0, 7);
    const [
      { month, everyday },
      { portfolio, ...history },
      loans,
      allAccounts,
      recent,
      uncategorized,
      methods,
      coming,
      schedules,
    ] = await Promise.all([
      this.envelopes.daily(scope, thisMonth, day),
      this.investments.withHistory(scope),
      this.loans.list(scope),
      this.bank.accounts(scope),
      this.bank.transactions(scope, list({}, RECENT)),
      this.bank.totals(scope.changeable, list({ uncategorized: true, kind: ['expense'] })),
      this.savings.forDashboard(scope, day),
      this.bills.comingInPln(scope, day),
      this.loans.schedules(scope),
    ]);

    const accounts = allAccounts.filter((a) => !a.business);
    const totals = portfolio.totals;
    const kept = accounts.filter((a) => a.balance !== null && a.rate !== null);
    const sums = await this.monthlySums(
      scope,
      kept.filter((a) => a.level === 'full').map((a) => a.id),
    );
    const before = shiftMonth(thisMonth, -1);
    const previous = month.envelopes.length ? [] : addedUp(everyday, before, monthRange(before).to);
    const valueOnly = portfolio.accounts
      .filter((a) => a.level === 'balance')
      .reduce((s, a) => s + grosze(a.value), 0);
    // PPK is retirement money: it stays out of savings.
    const ppk = portfolio.accounts
      .filter((a) => a.wrapper === 'ppk')
      .reduce((s, a) => s + grosze(a.value), 0);
    const noPrices = portfolio.holdings.filter(
      (h) =>
        h.canChange &&
        h.quantity > 0 &&
        (h.priceSource === 'traded' || h.stale) &&
        h.priceStatus !== 'pending',
    );

    return {
      day,
      budget: {
        month: month.month,
        from: month.from,
        to: month.to,
        started: month.started,
        /** Money to distribute; null for a child. */
        pool: month.money?.pool ?? null,
        envelopes: month.envelopes.length,
        amount: month.totals.amount,
        spent: month.totals.spent,
        /** Envelopes over their amount, the most first. */
        over: month.envelopes
          .filter((e) => e.over)
          .map(({ id, name, color, icon, left }) => ({ id, name, color, icon, left }))
          .sort((a, b) => a.left - b.left),
        noRate: month.noRate,
        duplicates: month.duplicates,
        ...pace(month.totals.amount, month.totals.spent, day, month.from, month.to),
        /** Everyday spending added up from the 1st to today. */
        days: addedUp(everyday, thisMonth, day),
        /** Without envelopes: the whole month before, to compare with; null when nothing is known of it. */
        previous: previous.at(-1) ? previous : null,
      },
      methods,
      /** The next payments, and what they take before the next income. */
      ahead: ahead(coming, day),
      /** What changed this month, each with a line of twelve months. */
      trends: {
        accounts: accountsTrend(
          kept.map((a) => ({ id: a.id, balance: a.balance!, rate: a.rate! })),
          sums,
          day,
        ),
        investments: totals ? investmentsTrend(history.dates, history.value, history.result, day) : null,
        loans: loansTrend(schedules, day),
      },
      investments: totals
        ? {
            value: totals.value,
            total: totals.total,
            own: totals.own,
            share: totals.share,
            since: totals.since,
            syncing: portfolio.syncing,
            chart: lastDays(history.dates, history.result, day),
          }
        : null,
      loans: loans.map((l) => ({
        id: l.id,
        name: l.name,
        bank: l.bank,
        balance: l.balance,
        payment: l.payment,
        dueDate: l.dueDate,
        /** Only of a loan seen in full. */
        terms:
          l.level === 'full'
            ? { principal: l.principal, interest: l.interest, leftCount: l.leftCount, end: l.end }
            : null,
      })),
      savings: savings(accounts, ((totals ? grosze(totals.value) : 0) + valueOnly - ppk) / 100),
      accounts: [
        ...accounts.map((a) => ({
          kind: 'bank' as const,
          id: a.id,
          name: a.name,
          currency: a.currency,
          balance: a.balance,
        })),
        ...portfolio.accounts.map((a) => ({
          kind: 'broker' as const,
          id: a.id,
          name: a.name,
          currency: 'PLN',
          balance: a.value,
        })),
      ],
      recent: recent.items,
      todo: {
        uncategorized: uncategorized.count,
        noEnvelope: month.envelopes.length ? month.unassigned.count : 0,
        noPrices: noPrices.map((h) => h.symbol),
      },
    };
  }

  /** What came to and left each account in every month; a child is not told of what somebody hid from them. */
  private monthlySums(scope: Scope, accounts: number[]) {
    return this.db.query<{ accountId: number; month: string; amount: number }>(
      `SELECT t.account_id AS "accountId", to_char(t.date, 'YYYY-MM') AS month, sum(t.amount) AS amount
       FROM ${countedTx('$2')} t WHERE t.account_id = ANY($1::bigint[])
         ${scope.member.role === 'child' ? `AND NOT ${personalRow('t')}` : ''} GROUP BY 1, 2`,
      [accounts, scope.member.id],
    );
  }
}
