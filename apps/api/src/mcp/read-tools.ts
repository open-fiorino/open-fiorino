import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { BankService, TRANSACTIONS } from '../bank/bank.service.js';
import { thisMonth, thisYear, today } from '../common/dates.js';
import { listSchema } from '../common/list.js';
import { EnvelopesService, MonthQuery } from '../envelopes/envelopes.service.js';
import { ACCOUNT_TYPES } from '../investments/brokers.js';
import { InvestmentsService, OPERATIONS } from '../investments/investments.service.js';
import { AnnexQuery, LoansService, SimulationQuery } from '../loans/loans.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { ThingsService } from '../things/things.service.js';
import { type Chart, monthChart, monthSums } from './months.js';
import { tr } from '../i18n/texts.js';

/** Where the numbers of one tool call come from, shown under an answer as "Jak to policzono". */
export interface Source {
  label: string;
  /** Path of the screen with the same numbers. */
  link: string;
  from?: string;
  to?: string;
  /** Rows counted, e.g. transactions. */
  count?: number;
}

export interface ReadTool {
  name: string;
  description: string;
  input: z.ZodObject;
  run(user: User, args: never): Promise<ToolResult>;
}

/** Data for the model, where it came from, and month sums the chat draws under its answer. */
export interface ToolResult {
  data: unknown;
  source: Source;
  chart?: Chart;
}

const tool = <S extends z.ZodObject>(
  name: string,
  description: string,
  input: S,
  run: (user: User, args: z.infer<S>) => Promise<ToolResult>,
): ReadTool => ({ name, description, input, run: run as ReadTool['run'] });

const isoDay = z.iso.date();

/**
 * Tools that only read, shared by the MCP server and the chat. Each runs as the person who asks, through the
 * same services as the screens, so it sees exactly what that person sees.
 */
@Injectable()
export class ReadTools {
  readonly all: ReadTool[];
  /** Only for MCP: what the write tools need, which the chat does not have. */
  readonly more: ReadTool[];

  constructor(
    investments: InvestmentsService,
    bank: BankService,
    envelopes: EnvelopesService,
    loans: LoansService,
    reports: ReportsService,
    things: ThingsService,
  ) {
    const operations = listSchema(OPERATIONS);
    const transactions = listSchema(TRANSACTIONS);
    const loanId = z.number().int().positive();
    const loanSource = (id: number) => ({ label: tr('mcp.sourceLoan'), link: `/loans/${id}` });
    this.all = [
      tool(
        'list_accounts',
        'Brokerage accounts the user sees: id, name, broker and brokerLabel, currency, wrapper (account type: regular, ike, ikze, oki, ppk) and level (full, or balance: value only, no operations).',
        z.object({}),
        async (user) => ({
          data: await investments.accounts(user),
          source: { label: tr('mcp.sourceBrokerAccounts'), link: '/investments' },
        }),
      ),
      tool(
        'get_portfolio',
        'What is held now, with cost, value and profit in PLN, plus totals. `quote` holds the same in the quote currency and, for foreign shares, the PLN profit split into the part from the price and from the exchange rate. Accounts known only by a stated value (e.g. PPK) carry `stated` with the change since the first statement, which includes contributions. Optionally for one account or one account type.',
        z.object({
          accountId: z.number().int().positive().optional(),
          type: z.enum(ACCOUNT_TYPES).optional().describe('Only accounts of this type'),
        }),
        async (user, { accountId, type }) => ({
          data: await investments.portfolio(user, { account: accountId, type }),
          source: { label: tr('mcp.sourcePortfolio'), link: '/investments' },
        }),
      ),
      tool(
        'list_transactions',
        'Saved brokerage operations (buys, sells, dividends, deposits), newest first. Use it to check what is already there before adding.',
        z.object({
          q: z.string().max(100).optional().describe('Symbol, company name or comment'),
          account: z.number().int().positive().optional(),
          from: isoDay.optional(),
          to: isoDay.optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(200).default(50),
        }),
        async (user, args) => {
          const page = await investments.operations(user, operations.parse(args));
          return {
            data: page,
            source: {
              label: tr('mcp.sourceOperations'),
              link: '/investments/operations',
              from: args.from,
              to: args.to,
              count: page.total,
            },
          };
        },
      ),
      tool(
        'list_bank_accounts',
        'Bank accounts the user sees, with balance; count of transactions only for accounts seen in full.',
        z.object({}),
        async (user) => ({
          data: await bank.accounts(user),
          source: { label: tr('mcp.sourceBankAccounts'), link: '/transactions' },
        }),
      ),
      tool(
        'search_bank_transactions',
        'Bank transactions, newest first, with totals of expenses and income over all matching rows. Amounts below zero are expenses. Use from and to for a period.',
        z.object({
          q: z.string().max(100).optional().describe('Words in the description, counterparty or category'),
          account: z.number().int().positive().optional(),
          kind: z.enum(['expense', 'income', 'transfer']).optional(),
          from: isoDay.optional(),
          to: isoDay.optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(100).default(30),
        }),
        async (user, args) => {
          const query = transactions.parse(args);
          const [page, totals] = await Promise.all([
            bank.transactions(user, query),
            bank.totals(user, query),
          ]);
          return {
            data: { ...page, totals },
            source: {
              label: tr('mcp.sourceTransactions'),
              link: '/transactions',
              from: args.from,
              to: args.to,
              count: page.total,
            },
          };
        },
      ),
      tool(
        'sum_by_month',
        'Bank expenses (or income) per month of one year, beside the same months of the year before, with totals for both years. Use it for questions about months or for comparing years. Amounts are positive. Months still ahead are null; `through` is the last day counted.',
        z.object({
          q: z.string().max(100).optional().describe('Words in the description, counterparty or category'),
          account: z.number().int().positive().optional(),
          kind: z.enum(['expense', 'income']).default('expense'),
          year: z.number().int().min(2000).max(2100).optional().describe('Default this year'),
          compare: z.boolean().default(true).describe('Also the year before'),
        }),
        async (user, { q, account, kind, year, compare }) => {
          const y = year ?? thisYear();
          const from = `${compare ? y - 1 : y}-01-01`;
          const query = transactions.parse({ q, account, from, to: `${y}-12-31` });
          const sums = monthSums(await bank.monthly(user, query), y, kind, compare, today());
          return {
            data: sums,
            chart: monthChart(sums, query.q),
            source: {
              label: tr('mcp.sourceTransactions'),
              link: '/transactions',
              from: `${y}-01-01`,
              to: sums.through ?? `${y}-12-31`,
              count: sums.transactions,
            },
          };
        },
      ),
      tool(
        'get_envelopes',
        'Envelopes of a month: the money to distribute (`money.pool`), the amount, spending and what is left per envelope with its colour (0-7), regular payments (`fixed`), jars, and spending in no envelope.',
        z.object({ month: MonthQuery.shape.month.optional().describe('YYYY-MM, default this month') }),
        async (user, { month }) => {
          const m = month ?? thisMonth();
          const data = await envelopes.month(user, m);
          return {
            data,
            source: {
              label: tr('mcp.sourceEnvelopes'),
              link: '/envelopes',
              from: data.from,
              to: data.to,
              count: data.envelopes.reduce((s, e) => s + e.count, 0) + data.unassigned.count,
            },
          };
        },
      ),
      tool(
        'list_loans',
        'Loans the user sees: balance left, next payment split into principal and interest, payments left, who repays it, the installment account. Of a loan shared by its balance only (level "balance"): the balance and the next payment.',
        z.object({}),
        async (user) => ({
          data: await loans.list(user),
          source: { label: tr('mcp.sourceLoans'), link: '/loans' },
        }),
      ),
      tool(
        'get_loan',
        "One loan in full: contract terms, who repays it (payer), the account and day its installment is collected, recorded changes (overpayments, rate changes, bank balances), this month's installment (paid, waiting or late, with the bank transaction), status, totals and the whole schedule, one row per installment.",
        z.object({ loanId }),
        async (user, { loanId: id }) => ({ data: await loans.details(user, id), source: loanSource(id) }),
      ),
      tool(
        'simulate_overpayment',
        'Overpayment calculator: what one overpayment, or the same amount every month, would save in interest and months, minus the bank fee. Saves nothing.',
        z.object({
          loanId,
          amount: z.number().positive().max(1e9),
          monthly: z.boolean().default(false).describe('true: the same amount with every installment'),
          effect: SimulationQuery.shape.effect.describe('shorter: fewer installments, lower: smaller ones'),
          from: isoDay.optional().describe('First overpayment, default today'),
        }),
        async (user, { loanId: id, ...s }) => ({
          data: await loans.simulate(user, id, s),
          source: loanSource(id),
        }),
      ),
      tool(
        'check_annex',
        'Annex calculator: whether paying for a new rate for some months pays off. Saves nothing.',
        z.object({
          loanId,
          cost: z.number().min(0).max(1e7).describe('What signing the annex costs'),
          rate: z.number().min(0).max(100).describe('New yearly rate in percent'),
          months: AnnexQuery.shape.months.describe('How many installments the new rate holds'),
        }),
        async (user, { loanId: id, ...a }) => ({
          data: await loans.annex(user, id, AnnexQuery.parse(a)),
          source: loanSource(id),
        }),
      ),
      tool(
        'list_things',
        'Homes, cars and other things of value the user sees, counted in net worth: kind, name, value today in PLN and `estimate`, the quarter of the Eurostat index of prices of existing dwellings a home was carried with since its last typed value. In full also the owner, the purchase, the joined loan and the typed values; of a thing shared by its value only (level "balance") nothing more. Sold ones have `soldOn` and no value.',
        z.object({}),
        async (user) => ({
          data: await things.list(user),
          source: { label: tr('mcp.sourceThings'), link: '/things' },
        }),
      ),
      tool(
        'get_yearly_report',
        'A year in numbers: net worth change split into savings and investment gains, income and expenses per month, categories against the year before, loan interest.',
        z.object({ year: z.number().int().min(2000).max(2100).optional().describe('Default this year') }),
        async (user, { year }) => {
          const y = year ?? thisYear();
          return {
            data: await reports.report(user, y),
            source: {
              label: tr('mcp.sourceReport', { year: y }),
              link: `/reports?year=${y}`,
              from: `${y}-01-01`,
              to: `${y}-12-31`,
            },
          };
        },
      ),
    ];

    this.more = [
      tool(
        'list_categories',
        'Categories of bank transactions: id and name. Use the id with set_transaction_category.',
        z.object({}),
        async (user) => ({
          data: await bank.categories(user),
          source: { label: tr('mcp.sourceCategories'), link: '/settings' },
        }),
      ),
    ];
  }

  find(name: string): ReadTool | undefined {
    return this.all.find((t) => t.name === name);
  }
}
