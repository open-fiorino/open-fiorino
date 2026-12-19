import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { BankService, TRANSACTIONS } from '../bank/bank.service.js';
import { listSchema } from '../common/list.js';
import { EnvelopesService, MonthQuery } from '../envelopes/envelopes.service.js';
import { InvestmentsService, OPERATIONS } from '../investments/investments.service.js';
import { LoansService } from '../loans/loans.service.js';
import { ReportsService } from '../reports/reports.service.js';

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
  run(user: User, args: never): Promise<{ data: unknown; source: Source }>;
}

const tool = <S extends z.ZodObject>(
  name: string,
  description: string,
  input: S,
  run: (user: User, args: z.infer<S>) => Promise<{ data: unknown; source: Source }>,
): ReadTool => ({ name, description, input, run: run as ReadTool['run'] });

const isoDay = z.iso.date();
const thisMonth = () => new Date().toISOString().slice(0, 7);
const thisYear = () => new Date().getUTCFullYear();

/**
 * Tools that only read, shared by the MCP server and the chat. Each runs as the person who asks, through the
 * same services as the screens, so it sees exactly what that person sees.
 */
@Injectable()
export class ReadTools {
  readonly all: ReadTool[];

  constructor(
    investments: InvestmentsService,
    bank: BankService,
    envelopes: EnvelopesService,
    loans: LoansService,
    reports: ReportsService,
  ) {
    const operations = listSchema(OPERATIONS);
    const transactions = listSchema(TRANSACTIONS);
    this.all = [
      tool(
        'list_accounts',
        'Brokerage accounts the user sees: id, name, currency, kind (regular, ike, ikze) and level (full, or balance: value only, no operations).',
        z.object({}),
        async (user) => ({
          data: await investments.accounts(user),
          source: { label: 'Rachunki maklerskie', link: '/inwestycje' },
        }),
      ),
      tool(
        'get_portfolio',
        'What is held now, with cost, value and profit in PLN, plus totals. `quote` holds the same in the quote currency and, for foreign shares, the PLN profit split into the part from the price and from the exchange rate. Optionally for one account.',
        z.object({ accountId: z.number().int().positive().optional() }),
        async (user, { accountId }) => ({
          data: await investments.portfolio(user, accountId),
          source: { label: 'Portfel', link: '/inwestycje' },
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
              label: 'Operacje na rachunkach maklerskich',
              link: '/operacje',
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
          source: { label: 'Konta bankowe', link: '/transakcje' },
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
              label: 'Transakcje z banku',
              link: '/transakcje',
              from: args.from,
              to: args.to,
              count: page.total,
            },
          };
        },
      ),
      tool(
        'get_envelopes',
        'Envelopes (monthly spending plan) of a month: plan, spent and left per envelope, and spending outside envelopes.',
        z.object({ month: MonthQuery.shape.month.optional().describe('YYYY-MM, default this month') }),
        async (user, { month }) => {
          const m = month ?? thisMonth();
          const data = await envelopes.month(user, m);
          return {
            data,
            source: {
              label: 'Koperty',
              link: '/koperty',
              from: data.from,
              to: data.to,
              count: data.envelopes.reduce((s, e) => s + e.count, 0) + data.unassigned.count,
            },
          };
        },
      ),
      tool(
        'list_loans',
        'Loans the user sees: balance left, next payment split into principal and interest, payments left.',
        z.object({}),
        async (user) => ({ data: await loans.list(user), source: { label: 'Kredyty', link: '/kredyty' } }),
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
              label: `Raport roczny ${y}`,
              link: `/raporty?rok=${y}`,
              from: `${y}-01-01`,
              to: `${y}-12-31`,
            },
          };
        },
      ),
    ];
  }

  find(name: string): ReadTool | undefined {
    return this.all.find((t) => t.name === name);
  }
}
