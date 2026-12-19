import { HttpException, Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { requireWrite } from '../common/access.js';
import { TradeInput, TradesService } from '../investments/trades.service.js';
import { ReadTools } from './read-tools.js';

const INSTRUCTIONS = `Bilans keeps a household's finances. These tools read bank transactions, envelopes, loans, yearly reports and the investment portfolio, and add historical brokerage transactions, for example ones read from screenshots of a broker's app.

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
    private readonly reads: ReadTools,
    private readonly trades: TradesService,
  ) {}

  serverFor(user: User): McpServer {
    const server = new McpServer({ name: 'bilans', version: '0.1.0' }, { instructions: INSTRUCTIONS });
    const read = { readOnlyHint: true, openWorldHint: false };

    for (const t of this.reads.all) {
      server.registerTool(
        t.name,
        { description: t.description, inputSchema: t.input.shape, annotations: read },
        (args) => run(async () => (await t.run(user, args as never)).data),
      );
    }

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
      (a) =>
        run(async () => {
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
    return server;
  }
}
