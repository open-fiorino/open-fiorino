import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, type Page, test } from '@playwright/test';
import { signUp, upload, xtbFile } from './helpers';

async function connect(page: Page, baseURL: string) {
  await page.goto('/ustawienia');
  await page.getByLabel('Nazwa tokenu').fill('Test');
  await page.getByRole('button', { name: 'Utwórz token' }).click();
  const token = /Bearer (bilans_[\w-]+)/.exec(await page.locator('pre').innerText())![1];
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/api/mcp', baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, data: JSON.parse((r.content as { text: string }[])[0].text) };
  };
  return { client, call };
}

test('an agent adds historical trades and they reach the chart', async ({ page, baseURL }) => {
  await signUp(page);
  const { client, call } = await connect(page, baseURL!);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual([
    'list_accounts',
    'get_portfolio',
    'list_transactions',
    'list_bank_accounts',
    'search_bank_transactions',
    'get_envelopes',
    'list_loans',
    'get_yearly_report',
    'create_account',
    'find_instrument',
    'add_transactions',
    'delete_transaction',
  ]);
  const account = (await call('create_account', { name: 'XTB' })).data.id;
  const batch = {
    accountId: account,
    transactions: [
      { type: 'buy', date: '2019-05-06', symbol: 'CDR.PL', quantity: 4, price: 100 },
      { type: 'buy', date: '2020-05-06', symbol: 'AAPL.US', quantity: 1, price: 50 },
    ],
  };
  expect((await call('add_transactions', batch)).data).toMatchObject({
    saved: false,
    rows: [
      { status: 'ready', amount: 400 },
      { status: 'ready', amount: 200 },
    ],
  });
  expect((await call('list_transactions')).data.total).toBe(0);

  const typed = await call('add_transactions', {
    accountId: account,
    transactions: [
      { type: 'buy', date: '2020-05-06', symbol: 'AAPL.US', quantity: 1, price: 50, fxRate: 3.9 },
    ],
  });
  expect(typed.data.rows[0]).toMatchObject({ amount: 195, fxRate: 3.9, fxSource: 'entered' });

  const saved = (await call('add_transactions', { ...batch, dryRun: false })).data;
  expect(saved).toMatchObject({ saved: true, rows: [{ status: 'added' }, { status: 'added' }] });
  const again = (await call('add_transactions', { ...batch, dryRun: false })).data;
  expect(again.rows.map((r: { status: string }) => r.status)).toEqual(['duplicate', 'duplicate']);
  expect((await call('list_transactions')).data.total).toBe(2);

  await page.goto('/inwestycje');
  await expect(page.getByRole('slider', { name: /Zysk i strata/ })).toBeVisible();
  await call('delete_transaction', { id: saved.rows[0].id });
  expect((await call('list_transactions')).data.total).toBe(1);
  await client.close();
});

test('a batch with a mistake saves nothing and says what is wrong', async ({ page, baseURL }) => {
  await signUp(page);
  const { client, call } = await connect(page, baseURL!);
  const accountId = (await call('create_account', { name: 'XTB' })).data.id;
  const r = await call('add_transactions', {
    accountId,
    dryRun: false,
    transactions: [
      { type: 'buy', date: '2019-05-06', symbol: 'CDR.PL', quantity: 4, price: 100 },
      { type: 'buy', date: '2019-05-06', symbol: 'CD Projekt', quantity: 4, price: 100 },
    ],
  });
  expect(r.data.saved).toBe(false);
  expect(r.data.rows[1].message).toContain('końcówkę rynku');
  expect((await call('list_transactions')).data.total).toBe(0);
  await client.close();
});

test('operations from a file are safe from agents, a revoked token stops working', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]),
  );
  const { client, call } = await connect(page, baseURL!);
  const id = (await call('list_transactions')).data.items[0].id;
  expect((await call('delete_transaction', { id })).error).toBe(true);
  expect((await call('list_transactions')).data.total).toBe(1);
  await page.getByRole('button', { name: 'Unieważnij' }).click();
  await expect(page.getByRole('button', { name: 'Unieważnij' })).toBeHidden();
  await expect(call('list_accounts')).rejects.toThrow();
  await client.close();
});
