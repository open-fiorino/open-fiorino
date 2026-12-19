import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BankService } from '../bank/bank.service.js';
import { Access, type Member, type Scope, seenTx } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { InvestmentsService, pnlOf } from '../investments/investments.service.js';
import { LoansService } from '../loans/loans.service.js';
import { SavingsService } from '../savings/savings.service.js';
import { lastDays, oldStatements, pace, savings } from './engine.js';

export const DashboardQuery = z.object({
  day: z.iso
    .date('Podaj dzień jako RRRR-MM-DD')
    .refine((d) => d >= '1990-01-01' && d <= '2100-12-31', 'Podaj dzień jako RRRR-MM-DD')
    .optional(),
});

const RECENT = 5;

/** One answer for the dashboard, from the same services as the screens it links to. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: Db,
    private readonly envelopes: EnvelopesService,
    private readonly investments: InvestmentsService,
    private readonly loans: LoansService,
    private readonly bank: BankService,
    private readonly access: Access,
    private readonly savings: SavingsService,
  ) {}

  async summary(m: Member, day = new Date().toISOString().slice(0, 10)) {
    const scope = await this.access.scope(m);
    const list = (filters: Record<string, unknown>, pageSize = 1) => ({
      page: 1,
      pageSize,
      sort: '-date',
      filters,
    });
    const [month, portfolio, loans, allAccounts, recent, uncategorized, statements, methods] =
      await Promise.all([
        this.envelopes.month(scope, day.slice(0, 7)),
        this.investments.portfolio(scope),
        this.loans.list(scope),
        this.bank.accounts(scope),
        this.bank.transactions(scope, list({}, RECENT)),
        this.bank.totals(scope, list({ uncategorized: true, kind: ['expense'] })),
        this.db.query<{ id: number; name: string; lastDate: string }>(
          `SELECT a.id, a.name, max(t.date) AS "lastDate" FROM bank_accounts a
         JOIN ${seenTx('$2')} t ON t.account_id = a.id AND t.source = 'file'
         WHERE a.id = ANY($1::bigint[]) AND NOT a.cash GROUP BY a.id, a.name`,
          [scope.ids('bank'), scope.member.id],
        ),
        this.savings.forDashboard(scope, day),
      ]);

    const accounts = allAccounts.filter((a) => !a.business);
    const totals = portfolio.totals;
    const chart = totals ? await this.profitChart(scope, day) : null;
    const valueOnly = portfolio.accounts
      .filter((a) => a.level === 'balance')
      .reduce((s, a) => s + Math.round(a.value * 100), 0);
    // PPK is retirement money: it stays out of savings.
    const ppk = portfolio.accounts
      .filter((a) => a.wrapper === 'ppk')
      .reduce((s, a) => s + Math.round(a.value * 100), 0);
    const noPrices = portfolio.holdings.filter(
      (h) => h.quantity > 0 && (h.priceSource === 'traded' || h.stale) && h.priceStatus !== 'pending',
    );

    return {
      day,
      budget: {
        month: month.month,
        from: month.from,
        to: month.to,
        envelopes: month.envelopes.length,
        hasPlan: month.hasPlan,
        plan: month.totals.plan,
        spent: month.totals.spent,
        over: month.totals.over,
        noRate: month.noRate,
        ...pace(month.totals.plan, month.totals.spent, day, month.from, month.to),
      },
      methods,
      investments: totals
        ? {
            value: totals.value,
            total: totals.total,
            bought: totals.bought,
            since: totals.since,
            syncing: portfolio.syncing,
            chart,
          }
        : null,
      loans: loans.map((l) => ({
        id: l.id,
        name: l.name,
        bank: l.bank,
        amount: l.amount,
        balance: l.balance,
        payment: l.payment,
        principal: l.principal,
        interest: l.interest,
        dueDate: l.dueDate,
        leftCount: l.leftCount,
        end: l.end,
      })),
      savings: savings(accounts, ((totals ? Math.round(totals.value * 100) : 0) + valueOnly - ppk) / 100),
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
        oldStatements: oldStatements(statements, day),
      },
    };
  }

  /** Total result (with sales and dividends) over the last year, as on the investments chart. */
  private async profitChart(scope: Scope, day: string) {
    const s = await this.investments.series(scope);
    const profit = s.dates.map((date, i) => {
      const point = {
        date,
        value: s.value[i],
        cost: s.cost[i],
        realized: s.realized[i],
        income: s.income[i],
        bought: s.bought[i],
      };
      return Math.round(pnlOf(point, 'total') * 100) / 100;
    });
    return lastDays(s.dates, profit, day);
  }
}
