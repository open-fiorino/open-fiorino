import { HttpException, Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { mayWrite } from '../common/access.js';
import { BankService } from '../bank/bank.service.js';
import { EnvelopesService, Move } from '../envelopes/envelopes.service.js';
import { ACCOUNT_TYPES, BROKER_IDS, BROKERS } from '../investments/brokers.js';
import { TradeInput, TradesService } from '../investments/trades.service.js';
import { LoansService } from '../loans/loans.service.js';
import { ReadTools } from './read-tools.js';

const INSTRUCTIONS = `OpenFiorino keeps a household's finances. These tools read bank transactions, envelopes, loans, yearly reports and the investment portfolio. With a token that may write they also add historical brokerage transactions (for example read from screenshots of a broker's app), cash transactions, categories of bank transactions, moves between envelopes, loan overpayments and rate changes.

Every tool that writes starts with dryRun: true, which checks everything and saves nothing. Show the user the result and send the same call with dryRun: false only after they agree.

Adding transactions:
1. list_accounts, and pick the account; create_account when there is none that fits. Any broker works the same way.
2. find_instrument for every share you are not sure of. Symbols carry the market: CDR.PL, AAPL.US, VWCE.DE.
3. add_transactions with dryRun: true. Show the user the rows and anything you could not read with certainty.
4. After the user agrees, send the same rows with dryRun: false.

A PPK or another account known only by its value: add_transactions with type "value" and the amount the account was worth that day.

Never guess a date, quantity or price that is not visible; ask. Prices are per share in the quote currency, amounts in the account currency. Rows marked "duplicate" are already saved and get skipped.`;

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });

const dryRun = z.boolean().default(true).describe('true only checks and saves nothing');
const isoDay = z.iso.date();
const rowId = z.number().int().positive();

const run = async (fn: () => Promise<unknown>) => {
  try {
    return json(await fn());
  } catch (e) {
    if (!(e instanceof HttpException)) throw e;
    return { ...json({ error: e.message }), isError: true };
  }
};

@Injectable()
export class McpTools {
  constructor(
    private readonly reads: ReadTools,
    private readonly trades: TradesService,
    private readonly bank: BankService,
    private readonly envelopes: EnvelopesService,
    private readonly loans: LoansService,
  ) {}

  /**
   * A read-only token or a role that only looks gets no tool that writes; the services refuse such a
   * member anyway (`Writes`).
   */
  serverFor(user: User): McpServer {
    const server = new McpServer({ name: 'openfiorino', version: '0.1.0' }, { instructions: INSTRUCTIONS });
    const read = { readOnlyHint: true, openWorldHint: false };

    for (const t of [...this.reads.all, ...this.reads.more]) {
      server.registerTool(
        t.name,
        { description: t.description, inputSchema: t.input.shape, annotations: read },
        (args) => run(async () => (await t.run(user, args as never)).data),
      );
    }

    server.registerTool(
      'find_instrument',
      {
        description:
          'Finds shares and ETFs by company name or ticker and returns symbols accepted by add_transactions.',
        inputSchema: { query: z.string().trim().min(2).max(60) },
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      ({ query }) => run(() => this.trades.search(query)),
    );

    if (user.tokenScope !== 'read' && mayWrite(user)) this.writes(server, user);
    return server;
  }

  private writes(server: McpServer, user: User): void {
    const adds = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
    const changes = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

    server.registerTool(
      'create_account',
      {
        description:
          'Creates a brokerage account to put transactions on. Use only when no existing account fits.',
        inputSchema: {
          name: z.string().trim().min(1).max(60),
          broker: z
            .enum(BROKER_IDS)
            .default('other')
            .describe(`Who keeps the account: ${BROKERS.map((b) => `${b.id} (${b.name})`).join(', ')}`),
          brokerName: z
            .string()
            .trim()
            .max(60)
            .optional()
            .describe('Name of the broker when broker is other'),
          wrapper: z
            .enum(ACCOUNT_TYPES)
            .default('regular')
            .describe(
              'regular, or a Polish retirement account: ike, ikze, oki, ppk. Only regular accounts go to PIT-38',
            ),
          currency: z.enum(['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF']).default('PLN'),
        },
      },
      (a) => run(() => this.trades.createAccount(user, a)),
    );

    server.registerTool(
      'add_transactions',
      {
        description:
          'Adds up to 200 transactions to one account. All or nothing: any invalid row stops the whole batch. Start with dryRun: true.',
        inputSchema: {
          accountId: z.number().int().positive(),
          transactions: z.array(TradeInput).min(1).max(200),
          dryRun: z.boolean().default(true).describe('true only checks the rows and saves nothing'),
          allowDuplicates: z
            .boolean()
            .default(false)
            .describe(
              'Save rows that look already present. Only when the user confirms there really were two',
            ),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      ({ accountId, transactions, dryRun, allowDuplicates }) =>
        run(() => this.trades.add(user, accountId, transactions, { source: 'mcp', dryRun, allowDuplicates })),
    );

    server.registerTool(
      'delete_transaction',
      {
        description:
          'Deletes one transaction added by hand or through MCP. Operations from a broker file cannot be deleted here.',
        inputSchema: { id: z.number().int().positive() },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      },
      ({ id }) =>
        run(async () => {
          await this.trades.remove(user, id);
          return { deleted: id };
        }),
    );

    server.registerTool(
      'add_cash_transaction',
      {
        description:
          'Adds a bank transaction by hand, by default to the cash account (created when there is none). Below zero is an expense. Without categoryId the category rules pick one.',
        inputSchema: {
          date: isoDay,
          amount: z
            .number()
            .min(-1e9)
            .max(1e9)
            .refine((x) => x !== 0, 'Amount cannot be zero'),
          description: z.string().trim().min(1).max(200),
          categoryId: rowId.optional().describe('From list_categories'),
          accountId: rowId.optional().describe('A bank account from list_bank_accounts, default cash'),
          dryRun,
        },
        annotations: adds,
      },
      ({ dryRun: trial, ...item }) =>
        run(async () => ({ saved: !trial, ...(await this.bank.add(user, item, trial)) })),
    );

    server.registerTool(
      'set_transaction_category',
      {
        description:
          'Sets the category of one bank transaction. With rule, similar transactions get it too, now and in future imports; `changed` says how many others.',
        inputSchema: {
          id: rowId.describe('Transaction id from search_bank_transactions'),
          categoryId: rowId.nullable().describe('From list_categories; null clears it'),
          rule: z
            .string()
            .trim()
            .max(60)
            .optional()
            .describe('A word from the description that marks similar transactions'),
          dryRun,
        },
        annotations: changes,
      },
      ({ id: txId, dryRun: trial, ...patch }) =>
        run(async () => ({ saved: !trial, ...(await this.bank.update(user, txId, patch, trial)) })),
    );

    server.registerTool(
      'move_envelope_money',
      {
        description:
          'Moves money of a month between envelopes, jars and the money to distribute (a side without an id). The source gives at most what it has.',
        inputSchema: { ...Move.shape, dryRun },
        annotations: changes,
      },
      ({ dryRun: trial, ...m }) =>
        run(async () => ({ saved: !trial, ...(await this.envelopes.move(user, m, trial)) })),
    );

    server.registerTool(
      'add_loan_overpayment',
      {
        description:
          'Records an overpayment already paid. Answers how the loan looks with it (`after`, and `before` on a dry run). For a future one use simulate_overpayment.',
        inputSchema: {
          loanId: rowId,
          date: isoDay,
          amount: z.number().positive().max(1e9),
          effect: z.enum(['shorter', 'lower']).describe('shorter: fewer installments, lower: smaller ones'),
          dryRun,
        },
        annotations: adds,
      },
      ({ loanId, dryRun: trial, ...e }) =>
        run(async () => ({
          saved: !trial,
          ...(await this.loans.addEvent(user, loanId, { type: 'overpayment', ...e }, trial)),
        })),
    );

    server.registerTool(
      'add_loan_rate_change',
      {
        description:
          'Records a new yearly rate from a day on, e.g. after the bank changed WIBOR. Answers how the loan looks with it.',
        inputSchema: {
          loanId: rowId,
          date: isoDay.describe('The rate counts from the first installment on or after this day'),
          rate: z.number().min(0).max(100).describe('Yearly rate in percent'),
          dryRun,
        },
        annotations: adds,
      },
      ({ loanId, dryRun: trial, ...e }) =>
        run(async () => ({
          saved: !trial,
          ...(await this.loans.addEvent(user, loanId, { type: 'rate', ...e }, trial)),
        })),
    );
  }
}
