import { HttpException, Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { requireWrite } from '../common/access.js';
import { listSchema } from '../common/list.js';
import { InvestmentsService, OPERATIONS } from '../investments/investments.service.js';
import { TradeInput, TradesService } from '../investments/trades.service.js';

const INSTRUCTIONS = `Bilans keeps a household's finances. These tools read the investment portfolio and add historical transactions, for example ones read from screenshots of a broker's app.

Adding transactions:
1. list_accounts, and pick the account; create_account when there is none that fits.
2. find_instrument for every share you are not sure of. Symbols carry the market: CDR.PL, AAPL.US, VWCE.DE.
3. add_transactions with dryRun: true. Show the user the rows and anything you could not read with certainty.
4. After the user agrees, send the same rows with dryRun: false.

Never guess a date, quantity or price that is not visible; ask. Prices are per share in the quote currency, amounts in the account currency. Rows marked "duplicate" are already saved and get skipped.`;

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });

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
    private readonly investments: InvestmentsService,
    private readonly trades: TradesService,
  ) {}

  serverFor(user: User): McpServer {
    const server = new McpServer({ name: 'bilans', version: '0.1.0' }, { instructions: INSTRUCTIONS });
    const read = { readOnlyHint: true, openWorldHint: false };

    server.registerTool(
      'list_accounts',
      {
        description:
          'Brokerage accounts the user sees: id, name, currency, kind (regular, ike, ikze) and level (full, or balance: value only, no operations).',
        annotations: read,
      },
      () => run(() => this.investments.accounts(user)),
    );

    server.registerTool(
      'create_account',
      {
        description:
          'Creates a brokerage account to put transactions on. Use only when no existing account fits.',
        inputSchema: {
          name: z.string().trim().min(1).max(60),
          wrapper: z
            .enum(['regular', 'ike', 'ikze'])
            .default('regular')
            .describe('IKE and IKZE are Polish retirement accounts'),
          currency: z.enum(['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF']).default('PLN'),
        },
      },
      (a) => run(async () => {
          requireWrite(user);
          return this.trades.createAccount(user, a.name, a.wrapper, a.currency);
        }),
    );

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

    server.registerTool(
      'get_portfolio',
      {
        description:
          'What is held now, with cost, value and profit in PLN, plus totals. Optionally for one account.',
        inputSchema: { accountId: z.number().int().positive().optional() },
        annotations: read,
      },
      ({ accountId }) => run(() => this.investments.portfolio(user, accountId)),
    );

    server.registerTool(
      'list_transactions',
      {
        description: 'Saved operations, newest first. Use it to check what is already there before adding.',
        inputSchema: {
          q: z.string().max(100).optional().describe('Symbol, company name or comment'),
          account: z.number().int().positive().optional(),
          from: z.iso.date().optional(),
          to: z.iso.date().optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(200).default(50),
        },
        annotations: read,
      },
      (args) => run(async () => this.investments.operations(user, listSchema(OPERATIONS).parse(args))),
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
        run(() =>
          this.trades.add(user, accountId, transactions, { source: 'mcp', dryRun, allowDuplicates }),
        ),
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
    return server;
  }
}
