import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BankService } from '../bank/bank.service.js';
import { BillsService } from '../bills/bills.service.js';
import { Access, countedTx, personalRow, seenTx, type Member, type Scope } from '../common/access.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { sumMoney } from '../common/money.js';
import { day } from '../common/zod.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { InvestmentsService } from '../investments/investments.service.js';
import { LayoutService } from '../layout/layout.service.js';
import { LoansService } from '../loans/loans.service.js';
import { SavingsService } from '../savings/savings.service.js';
import { DepositsService } from '../deposits/deposits.service.js';
import {
  accountsTrend,
  addedUp,
  ahead,
  depositsTrend,
  investmentsTrend,
  loansTrend,
  lowerSpending,
  monthEnds,
  pace,
  onAccounts,
  toSort,
  withPayments,
} from './engine.js';

export const DashboardQuery = z.object({
  day: day.optional(),
});

const RECENT = 5;
/** The key under which the news of lower spending of a month is closed, as a reminder is. */
const spendingKey = (month: string) => `spending:${month}`;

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
    private readonly deposits: DepositsService,
    private readonly layout: LayoutService,
  ) {}

  /**
   * Good news of spending for things to do: the last whole month clearly below the one before, from home accounts
   * seen in full. Null without the pillar of saving or a budget, or once closed for that month.
   */
  async lower(m: Member, day = today()) {
    const [layout, methods] = await Promise.all([this.layout.get(m), this.savings.methods(m.householdId)]);
    if (!layout.features.saving.on || methods.budget === 'none') return { lower: null };
    const month = shiftMonth(day.slice(0, 7), -1);
    const before = shiftMonth(month, -1);
    const closed = await this.db.one(
      'SELECT 1 FROM reminder_marks WHERE user_id = $1 AND key = $2 AND closed',
      [m.id, spendingKey(month)],
    );
    if (closed) return { lower: null };
    const scope = await this.access.scope(m);
    const ids = scope.home();
    const [spent, accounts] = await Promise.all([
      this.envelopes.everydayByMonth(scope, before, month),
      this.db.query<{ months: string[]; lastFile: string | null }>(
        `SELECT coalesce(array_agg(DISTINCT to_char(t.date, 'YYYY-MM'))
                  FILTER (WHERE t.date BETWEEN $2::date AND $3::date), '{}') AS months,
                max(t.date) FILTER (WHERE t.source = 'file') AS "lastFile"
         FROM unnest($1::bigint[]) AS a(id) LEFT JOIN ${seenTx('$4')} t ON t.account_id = a.id GROUP BY a.id`,
        [ids, monthRange(before).from, monthRange(month).to, m.id],
      ),
    ]);
    const lower = lowerSpending(day, spent, accounts);
    return { lower: lower && { ...lower, key: spendingKey(month) } };
  }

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
      onDeposits,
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
      this.deposits.worth(scope.ids('deposit', 'balance'), monthEnds(day)),
    ]);

    const accounts = allAccounts.filter((a) => !a.business);
    const kept = accounts.filter((a) => a.balance !== null && a.rate !== null);
    const sums = await this.monthlySums(
      scope,
      kept.filter((a) => a.level === 'full').map((a) => a.id),
    );
    const before = shiftMonth(thisMonth, -1);
    const previous = month.envelopes.length ? [] : addedUp(everyday, before, monthRange(before).to);
    const noPrices = portfolio.holdings.filter(
      (h) =>
        h.canChange &&
        h.quantity > 0 &&
        (h.priceSource === 'traded' || h.stale) &&
        h.priceStatus !== 'pending' &&
        h.priceStatus !== 'waiting',
    );

    // Accounts seen only by their value count when there is no other, as Investments then shows them.
    const held = portfolio.holdings.filter((h) => h.quantity > 0);
    // Shares priced only by their purchase would show a result of zero that nobody earned.
    const priced = !held.length || held.some((h) => h.priceSource !== 'traded');
    const trend = investmentsTrend(history.dates, history.value, history.result, day);
    const valued =
      portfolio.totals?.value ??
      (portfolio.accounts.length ? sumMoney(portfolio.accounts.map((a) => a.value)) : null);
    return {
      day,
      budget: {
        month: month.month,
        started: month.started,
        /** Money to distribute; null for a child. */
        pool: month.money?.pool ?? null,
        envelopes: month.envelopes.map(({ id, name, color, icon, amount, carried, left, over }) => ({
          id,
          name,
          color,
          icon,
          /** All it had this month. */
          amount: sumMoney([amount, carried]),
          left,
          over,
        })),
        amount: month.totals.amount,
        spent: month.totals.spent,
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
      ahead: ahead(withPayments(coming, methods.addOns.bills), day),
      /** What changed this month, each with the amount of today and a line of twelve months. */
      accounts: {
        /** All accounts, also of brokers, and the bank ones whose balance counts. */
        count: accounts.length + portfolio.accounts.length,
        known: kept.length,
        /** Bank accounts of the home, as "Konta" lists them; `pln` is the balance at today's rate. */
        items: accounts.map(({ id, name, currency, balance, pln }) => ({ id, name, currency, balance, pln })),
        ...onAccounts(accounts),
        ...accountsTrend(
          kept.map((a) => ({ id: a.id, balance: a.balance!, rate: a.rate! })),
          sums,
          day,
        ),
      },
      investments:
        valued === null
          ? null
          : {
              value: valued,
              syncing: portfolio.syncing,
              line: trend.line,
              change: priced ? trend.change : null,
              /** The last session of all shares, as on Investments; null for those who see only the value. */
              session: portfolio.totals?.day ?? null,
              /** The whole result and its share of own money, as on Investments. */
              result:
                priced && portfolio.totals
                  ? { amount: portfolio.totals.total, share: portfolio.totals.share }
                  : null,
            },
      /** Term deposits the person sees, as "Konta" sums them; null without any this year. */
      deposits: onDeposits.some((v) => v !== 0)
        ? { value: onDeposits.at(-1)!, ...depositsTrend(onDeposits) }
        : null,
      loans: loans.length
        ? {
            count: loans.length,
            balance: sumMoney(loans.map((l) => l.balance)),
            ...loansTrend(schedules, day),
          }
        : null,
      recent: recent.items,
      todo: {
        ...toSort(methods.budget, {
          uncategorized: uncategorized.count,
          noEnvelope: month.envelopes.length ? month.unassigned.count : 0,
        }),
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
