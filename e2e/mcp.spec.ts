import { createHash, randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiToken, joinHousehold, mcp, share, signUp, sql, upload, xtbFile } from './helpers';

const READS = [
  'list_accounts',
  'get_portfolio',
  'list_transactions',
  'list_bank_accounts',
  'search_bank_transactions',
  'sum_by_month',
  'get_envelopes',
  'list_loans',
  'get_loan',
  'simulate_overpayment',
  'check_annex',
  'list_things',
  'list_deposits',
  'get_yearly_report',
  'list_categories',
  'find_instrument',
];
const WRITES = [
  'create_account',
  'add_transactions',
  'delete_transaction',
  'add_cash_transaction',
  'set_transaction_category',
  'move_envelope_money',
  'add_loan_overpayment',
  'add_loan_rate_change',
];

async function connect(
  page: Page,
  baseURL: string,
  scope: 'Tylko odczyt' | 'Odczyt i zapis' = 'Odczyt i zapis',
) {
  await page.goto('/settings/account');
  await page.locator('main').getByRole('button', { name: 'Agent AI (MCP)' }).click();
  await page
    .getByRole('dialog', { name: 'Agent AI (MCP)' })
    .getByRole('button', { name: 'Nowy klucz' })
    .click();
  await page.getByLabel('Nazwa klucza').fill('Test');
  await page.getByRole('group', { name: 'Co może klucz' }).getByRole('button', { name: scope }).click();
  await page.getByRole('button', { name: 'Utwórz klucz' }).click();
  const token = /Bearer (openfiorino_[\w-]+)/.exec(await page.locator('pre').innerText())![1];
  return mcp(baseURL, token);
}

test('an agent adds historical trades and they reach the chart', async ({ page, baseURL }) => {
  await signUp(page);
  const { client, call } = await connect(page, baseURL!);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual([...READS, ...WRITES]);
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

  await page.goto('/investments');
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

test('a read-only token reads everything and writes nothing @phone', async ({ page, baseURL }) => {
  await signUp(page);
  await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 100000, firstDue: '2024-01-15', months: 120, rate: 6, kind: 'equal' },
  });
  const { client, call } = await connect(page, baseURL!, 'Tylko odczyt');
  await expect(page.getByRole('row', { name: /Test/ })).toContainText('tylko odczyt');
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(READS);
  const [loan] = (await call('list_loans')).data;
  const loanId = loan.id;
  const reads: Record<string, Record<string, unknown>> = {
    get_yearly_report: { year: 2025 },
    get_loan: { loanId },
    simulate_overpayment: { loanId, amount: 1000, effect: 'lower' },
    check_annex: { loanId, cost: 500, rate: 5, months: 12 },
    find_instrument: { query: 'CD Projekt' },
  };
  for (const name of READS) expect((await call(name, reads[name])).error, name).toBe(false);
  expect((await call('get_loan', { loanId })).data.schedule).toHaveLength(120);

  const writes: Record<string, Record<string, unknown>> = {
    create_account: { name: 'XTB' },
    add_transactions: {
      accountId: 1,
      dryRun: false,
      transactions: [{ type: 'deposit', date: '2024-01-05', amount: 1 }],
    },
    delete_transaction: { id: 1 },
    add_cash_transaction: { date: '2026-12-01', amount: -10, description: 'Kawa', dryRun: false },
    set_transaction_category: { id: 1, categoryId: null, dryRun: false },
    move_envelope_money: { month: '2026-12', from: 1, to: 2, amount: 1, dryRun: false },
    add_loan_overpayment: { loanId, date: '2025-02-01', amount: 1000, effect: 'shorter', dryRun: false },
    add_loan_rate_change: { loanId, date: '2025-02-01', rate: 5, dryRun: false },
  };
  for (const name of WRITES) expect((await call(name, writes[name])).error, name).toBe(true);
  expect((await call('get_loan', { loanId: loan.id })).data.events).toEqual([]);
  expect((await call('list_bank_accounts')).data).toEqual([]);
  expect((await call('list_accounts')).data).toEqual([]);
  await client.close();
});

test('an agent adds a cash expense, sets its category and moves money between envelopes', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  const { client, call } = await connect(page, baseURL!);
  const categories: { id: number; name: string }[] = (await call('list_categories')).data;
  const id = (name: string) => categories.find((c) => c.name === name)!.id;

  const expense = { date: '2026-12-05', amount: -42.5, description: 'Biedronka zakupy' };
  const trial = (await call('add_cash_transaction', expense)).data;
  expect(trial).toMatchObject({ saved: false, categoryId: id('Jedzenie'), transfer: false });
  expect((await call('list_bank_accounts')).data).toEqual([]);
  const added = (await call('add_cash_transaction', { ...expense, dryRun: false })).data;
  expect(added.saved).toBe(true);
  expect((await call('list_bank_accounts')).data).toMatchObject([{ name: 'Gotówka' }]);

  const change = { id: added.id, categoryId: id('Na mieście') };
  expect((await call('set_transaction_category', change)).data).toEqual({ saved: false, changed: 0 });
  const search = async () => (await call('search_bank_transactions', { q: 'Biedronka' })).data;
  expect((await search()).items[0].category).toBe('Jedzenie');
  await call('set_transaction_category', { ...change, dryRun: false });
  expect((await search()).items[0].category).toBe('Na mieście');
  expect((await search()).totals.expenses).toBe(42.5);

  for (const [name, plan] of [
    ['Jedzenie', 500],
    ['Rozrywka i podróże', 100],
  ] as const) {
    const r = await page.request.post('/api/envelopes', {
      data: { month: '2026-12', name, amount: plan },
    });
    expect(r.ok()).toBe(true);
  }
  const plans = async () =>
    Object.fromEntries(
      (await call('get_envelopes', { month: '2026-12' })).data.envelopes.map(
        (e: { name: string; amount: number }) => [e.name, e.amount],
      ),
    );
  const envelopes = (await call('get_envelopes', { month: '2026-12' })).data.envelopes;
  const envelope = (name: string) => envelopes.find((e: { name: string }) => e.name === name).id;
  const move = {
    month: '2026-12',
    from: { envelope: envelope('Jedzenie') },
    to: { envelope: envelope('Rozrywka i podróże') },
    amount: 50,
  };
  expect((await call('move_envelope_money', move)).data).toEqual({
    saved: false,
    from: 450,
    to: 150,
  });
  expect(await plans()).toEqual({ Jedzenie: 500, 'Rozrywka i podróże': 100 });
  await call('move_envelope_money', { ...move, dryRun: false });
  expect(await plans()).toEqual({ Jedzenie: 450, 'Rozrywka i podróże': 150 });
  const tooMuch = await call('move_envelope_money', { ...move, amount: 1000 });
  expect(tooMuch).toMatchObject({
    error: true,
    data: { error: expect.stringContaining('Zostało tu tylko 450,00') },
  });
  await client.close();
});

test('an agent reads a loan with its calculators and records an overpayment and a new rate', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  const created = await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 300000, firstDue: '2024-01-15', months: 360, rate: 7.2, kind: 'equal' },
  });
  const loanId = (await created.json()).id;
  const { client, call } = await connect(page, baseURL!);
  expect((await call('list_loans')).data).toMatchObject([{ id: loanId, name: 'Dom' }]);
  const loan = (await call('get_loan', { loanId })).data;
  expect(loan.schedule).toHaveLength(360);
  expect(loan.events).toEqual([]);

  const simulated = (await call('simulate_overpayment', { loanId, amount: 10000, effect: 'shorter' })).data;
  expect(simulated.savedInterest).toBeGreaterThan(0);
  expect(simulated.fewerMonths).toBeGreaterThan(0);
  const annex = (await call('check_annex', { loanId, cost: 1000, rate: 6, months: 60 })).data;
  expect(annex.newPayment).toBeLessThan(annex.payment);

  const overpayment = { loanId, date: '2025-03-01', amount: 20000, effect: 'shorter' };
  const trial = (await call('add_loan_overpayment', overpayment)).data;
  expect(trial).toMatchObject({ saved: false, id: null });
  expect(trial.after.leftCount).toBeLessThan(trial.before.leftCount);
  expect((await call('get_loan', { loanId })).data.events).toEqual([]);
  const saved = (await call('add_loan_overpayment', { ...overpayment, dryRun: false })).data;
  expect(saved.after).toEqual(trial.after);
  expect((await call('list_loans')).data[0].leftCount).toBe(trial.after.leftCount);

  const rate = { loanId, date: '2025-06-01', rate: 5.5 };
  expect((await call('add_loan_rate_change', rate)).data.after.dueRate).toBe(5.5);
  await call('add_loan_rate_change', { ...rate, dryRun: false });
  const after = (await call('get_loan', { loanId })).data;
  expect(after.events.map((e: { type: string }) => e.type)).toEqual(['overpayment', 'rate']);
  const future = await call('add_loan_overpayment', { ...overpayment, date: '2099-01-01', dryRun: false });
  expect(future.error).toBe(true);
  await client.close();
});

test('a viewer and a child with a write token change nothing through MCP', async ({ browser, baseURL }) => {
  const owner = await browser.newPage();
  await signUp(owner);
  const { householdId } = await (await owner.request.get('/api/auth/me')).json();
  const own = await connect(owner, baseURL!);
  const added = (
    await own.call('add_cash_transaction', {
      date: '2026-12-05',
      amount: -10,
      description: 'Kawa',
      dryRun: false,
    })
  ).data;
  await share('bank', added.accountId);
  for (const [name, plan] of [
    ['Jedzenie', 500],
    ['Rozrywka i podróże', 100],
  ] as const) {
    await owner.request.post('/api/envelopes', { data: { month: '2026-12', name, amount: plan } });
  }
  const envelopes = (await own.call('get_envelopes', { month: '2026-12' })).data.envelopes;
  const loanId = (
    await (
      await owner.request.post('/api/loans', {
        data: { name: 'Dom', amount: 100000, firstDue: '2024-01-15', months: 120, rate: 6, kind: 'equal' },
      })
    ).json()
  ).id;
  await share('loan', loanId);
  const categoryId = (await own.call('list_categories')).data[0].id;
  const state = async () => ({
    tx: (await own.call('search_bank_transactions', {})).data.items,
    accounts: (await own.call('list_bank_accounts')).data,
    envelopes: (await own.call('get_envelopes', { month: '2026-12' })).data.envelopes,
    loan: (await own.call('get_loan', { loanId })).data.events,
  });
  const before = await state();

  const cash = { date: '2026-12-06', amount: -5, description: 'Bułki' };
  const writes: [string, Record<string, unknown>][] = [
    ['create_account', { name: 'XTB' }],
    ['add_cash_transaction', cash],
    ['add_cash_transaction', { ...cash, accountId: added.accountId }],
    ['set_transaction_category', { id: added.id, categoryId }],
    [
      'move_envelope_money',
      {
        month: '2026-12',
        from: { envelope: envelopes[0].id },
        to: { envelope: envelopes[1].id },
        amount: 10,
      },
    ],
    ['add_loan_overpayment', { loanId, date: '2025-02-01', amount: 1000, effect: 'shorter' }],
    ['add_loan_rate_change', { loanId, date: '2025-02-01', rate: 5 }],
  ];
  for (const role of ['viewer', 'child'] as const) {
    const page = await browser.newPage();
    await signUp(page);
    await joinHousehold(page, householdId, role);
    const made = await page.request.post('/api/auth/tokens', {
      data: { name: 'Agent' },
    });
    const { token, scope } = await made.json();
    expect(scope).toBe('write');
    const { client, call } = await mcp(baseURL!, token);
    for (const [name, args] of writes) {
      for (const dryRun of [true, false]) {
        expect((await call(name, { ...args, dryRun })).error, `${role} ${name} ${dryRun}`).toBe(true);
      }
    }
    await client.close();
    await page.close();
  }
  expect(await state()).toEqual(before);
  await own.client.close();
  await owner.close();
});

test('a token made before the rename still opens MCP, and a new one starts with the new name', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  const fresh = await apiToken(page.request, 'read');
  expect(fresh).toMatch(/^openfiorino_[\w-]{43}$/);
  const { id } = await (await page.request.get('/api/auth/me')).json();
  // The way the app made tokens under its working name.
  const old = `bilans_${randomBytes(32).toString('base64url')}`;
  await sql(`INSERT INTO api_tokens (user_id, name, token_hash, scope) VALUES ($1, 'Old', $2, 'read')`, [
    id,
    createHash('sha256').update(old).digest('hex'),
  ]);
  for (const token of [old, fresh]) {
    const { call } = await mcp(baseURL!, token);
    expect((await call('list_accounts')).error).toBe(false);
  }
  await expect(mcp(baseURL!, `${old}x`)).rejects.toThrow();
});

const ADDRESSES = ['/mcp', '/api/mcp'] as const;

test('MCP answers at /mcp and at /api/mcp alike', async ({ page, playwright, baseURL }) => {
  await signUp(page);
  const writing = await apiToken(page.request);
  const reading = await apiToken(page.request, 'read');
  const raw = (token?: string) =>
    playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {},
    });
  const nobody = await raw();
  const agent = await raw(writing);

  for (const path of ADDRESSES) {
    const { client, call } = await mcp(baseURL!, writing, path);
    expect(
      (await client.listTools()).tools.map((t) => t.name),
      path,
    ).toEqual([...READS, ...WRITES]);
    expect((await call('create_account', { name: `XTB ${path}` })).error, path).toBe(false);
    await client.close();
    const reader = await mcp(baseURL!, reading, path);
    expect(
      (await reader.client.listTools()).tools.map((t) => t.name),
      path,
    ).toEqual(READS);
    await reader.client.close();

    for (const method of ['POST', 'GET']) {
      const r = await nobody.fetch(path, { method, data: method === 'POST' ? {} : undefined });
      expect(r.status(), `${method} ${path}`).toBe(401);
      expect(r.headers()['content-type'], `${method} ${path}`).not.toContain('html');
      expect(r.headers()['cache-control'], `${method} ${path}`).toBe('no-store');
    }
    for (const method of ['GET', 'DELETE']) {
      const r = await agent.fetch(path, { method });
      expect(r.status(), `${method} ${path}`).toBe(405);
      expect(r.headers()['cache-control'], `${method} ${path}`).toBe('no-store');
    }
    const listed = await agent.post(path, {
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      headers: { Accept: 'application/json, text/event-stream' },
    });
    expect(listed.status(), path).toBe(200);
    expect(listed.headers()['cache-control'], path).toBe('no-store');
  }
  const { call } = await mcp(baseURL!, writing, '/api/mcp');
  expect((await call('list_accounts')).data.map((a: { name: string }) => a.name).sort()).toEqual([
    'XTB /api/mcp',
    'XTB /mcp',
  ]);

  const [{ id }] = (await (await page.request.get('/api/auth/tokens')).json()).filter(
    (t: { scope: string }) => t.scope === 'write',
  );
  expect((await page.request.delete(`/api/auth/tokens/${id}`)).ok()).toBe(true);
  for (const path of ADDRESSES) {
    const r = await agent.post(path, { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(r.status(), path).toBe(401);
    expect(r.headers()['content-type'], path).not.toContain('html');
    await expect(mcp(baseURL!, writing, path)).rejects.toThrow();
  }
  await nobody.dispose();
  await agent.dispose();
});
