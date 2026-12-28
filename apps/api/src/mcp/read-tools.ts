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
import { DepositsService } from '../deposits/deposits.service.js';
import { monthSums } from './months.js';

export interface ReadTool {
  name: string;
  description: string;
  input: z.ZodObject;
  /** The answer for the agent. */
  run(user: User, args: never): Promise<unknown>;
}

const tool = <S extends z.ZodObject>(
  name: string,
  description: string,
  input: S,
  run: (user: User, args: z.infer<S>) => Promise<unknown>,
): ReadTool => ({ name, description, input, run: run as ReadTool['run'] });

const isoDay = z.iso.date();

/**
 * Tools of the MCP server that only read. Each runs as the person who asks, through the same services as the
 * screens, so it sees exactly what that person sees.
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
    things: ThingsService,
    deposits: DepositsService,
  ) {
    const operations = listSchema(OPERATIONS);
    const transactions = listSchema(TRANSACTIONS);
    const loanId = z.number().int().positive();
    this.all = [
      tool(
        'list_accounts',
        'Brokerage accounts the user sees: id, name, broker and brokerLabel, currency, wrapper (account type: regular, ike, ikze, oki, ppk) and level (full, or balance: value only, no operations).',
        z.object({}),
        (user) => investments.accounts(user),
      ),
      tool(
        'get_portfolio',
        'What is held now, with cost, value and profit in PLN, plus totals. `quote` holds the same in the quote currency and, for foreign shares, the PLN profit split into the part from the price and from the exchange rate. Accounts known only by a stated value (e.g. PPK) carry `stated` with the change since the first statement, which includes contributions. Optionally for one account or one account type.',
        z.object({
          accountId: z.number().int().positive().optional(),
          type: z.enum(ACCOUNT_TYPES).optional().describe('Only accounts of this type'),
        }),
        (user, { accountId, type }) => investments.portfolio(user, { account: accountId, type }),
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
        (user, args) => investments.operations(user, operations.parse(args)),
      ),
      tool(
        'list_bank_accounts',
        'Bank accounts the user sees, with balance; count of transactions only for accounts seen in full.',
        z.object({}),
        (user) => bank.accounts(user),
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
          return { ...page, totals };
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
          return monthSums(await bank.monthly(user, query), y, kind, compare, today());
        },
      ),
      tool(
        'get_envelopes',
        'Envelopes of a month: the money to distribute (`money.pool`), the amount, spending and what is left per envelope with its colour (0-7), regular payments (`fixed`), jars, and spending in no envelope.',
        z.object({ month: MonthQuery.shape.month.optional().describe('YYYY-MM, default this month') }),
        (user, { month }) => envelopes.month(user, month ?? thisMonth()),
      ),
      tool(
        'list_loans',
        'Loans the user sees: balance left, next payment split into principal and interest, payments left, who repays it, the installment account. Of a loan shared by its balance only (level "balance"): the balance and the next payment.',
        z.object({}),
        (user) => loans.list(user),
      ),
      tool(
        'get_loan',
        "One loan in full: contract terms, who repays it (payer), the account and day its installment is collected, recorded changes (overpayments, rate changes, bank balances), this month's installment (paid, waiting or late, with the bank transaction), status, totals and the whole schedule, one row per installment.",
        z.object({ loanId }),
        (user, { loanId: id }) => loans.details(user, id),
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
        (user, { loanId: id, ...s }) => loans.simulate(user, id, s),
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
        (user, { loanId: id, ...a }) => loans.annex(user, id, AnnexQuery.parse(a)),
      ),
      tool(
        'list_things',
        'Homes, cars and other things of value the user sees, counted in net worth: kind, name, value today in PLN and `estimate`, the quarter of the Eurostat index of prices of existing dwellings a home was carried with since its last typed value. In full also the owner, the purchase, the joined loan and the typed values; of a thing shared by its value only (level "balance") nothing more. Sold ones have `soldOn` and no value.',
        z.object({}),
        (user) => things.list(user),
      ),
      tool(
        'list_deposits',
        'Term deposits the user sees, counted in savings and net worth from their first day: bank, currency, `status` (coming, open, waiting: past the last day with nobody saying what happened, closed), value today with interest after the 19% tax counted day by day, the same in PLN at the NBP rate, and `total` in PLN. In full also the amount, the yearly rate, the first and last day, capitalization, interest so far, the outlook at the end and the outcome; of a deposit shared by its value only (level "balance") nothing more.',
        z.object({}),
        (user) => deposits.list(user),
      ),
      tool(
        'get_yearly_report',
        'A year in numbers: net worth change split into savings and investment gains, income and expenses per month, categories against the year before, loan interest.',
        z.object({ year: z.number().int().min(2000).max(2100).optional().describe('Default this year') }),
        (user, { year }) => reports.report(user, year ?? thisYear()),
      ),
      tool(
        'list_categories',
        'Categories of bank transactions: id and name. Use the id with set_transaction_category.',
        z.object({}),
        (user) => bank.categories(user),
      ),
    ];
  }
}
