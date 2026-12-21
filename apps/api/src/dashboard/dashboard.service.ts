import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BankService } from '../bank/bank.service.js';
import { Access, type Member, type Scope } from '../common/access.js';
import { today } from '../common/dates.js';
import { grosze, round2 } from '../common/money.js';
import { day } from '../common/zod.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { InvestmentsService, pnlOf } from '../investments/investments.service.js';
import { LoansService } from '../loans/loans.service.js';
import { SavingsService } from '../savings/savings.service.js';
import { lastDays, pace, savings } from './engine.js';

export const DashboardQuery = z.object({
  day: day.optional(),
});

const RECENT = 5;

/** One answer for the dashboard, from the same services as the screens it links to. */
@Injectable()
export class DashboardService {
  constructor(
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
    const [month, portfolio, loans, allAccounts, recent, uncategorized, methods] = await Promise.all([
      this.envelopes.month(scope, day.slice(0, 7)),
      this.investments.portfolio(scope),
      this.loans.list(scope),
      this.bank.accounts(scope),
      this.bank.transactions(scope, list({}, RECENT)),
      this.bank.totals(scope.changeable, list({ uncategorized: true, kind: ['expense'] })),
      this.savings.forDashboard(scope, day),
    ]);

    const accounts = allAccounts.filter((a) => !a.business);
    const totals = portfolio.totals;
    const chart = totals ? await this.profitChart(scope, day) : null;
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
      },
      methods,
      investments: totals
        ? {
            value: totals.value,
            total: totals.total,
            own: totals.own,
            share: totals.share,
            since: totals.since,
            syncing: portfolio.syncing,
            chart,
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
        stated: s.stated[i],
      };
      return round2(pnlOf(point, 'total'));
    });
    return lastDays(s.dates, profit, day);
  }
}
