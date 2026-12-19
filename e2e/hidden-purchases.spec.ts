import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { joinHousehold, sql } from './helpers';

/**
 * Ola hides two gifts bought last month from Jan. Jan sees them only as "Wydatki osobiste: Ola":
 * one sum a month, on every route and in MCP, while every total still matches Ola's.
 */

const prev = (() => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
})();
const day = (n: number) => `${prev}-${String(n).padStart(2, '0')}`;
const SECRETS = ['ALLEGRO', 'EMPIK', '389.37', '129.99', day(11), day(17), 'NIESPODZIANKA', 'SEKRET'];

interface Person {
  page: Page;
  id: number;
  householdId: number;
}

async function person(browser: Browser, name: string): Promise<Person> {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, id: me.id, householdId: me.householdId };
}

async function json(request: APIRequestContext, url: string) {
  const r = await request.get(url);
  expect(r.status(), url).toBe(200);
  return r.json();
}

async function household(browser: Browser) {
  const ola = await person(browser, 'Ola');
  const jan = await person(browser, 'Jan');
  await joinHousehold(jan.page, ola.householdId, 'manager');
  const r = ola.page.request;
  const account = await (await r.post('/api/bank/accounts', { data: { name: 'Konto Oli' } })).json();
  const categories: { id: number; name: string }[] = await json(r, '/api/bank/categories');
  const gifts = categories.find((c) => c.name === 'Prezenty')!.id;
  await r.post('/api/envelopes', {
    data: { month: prev, name: 'Prezenty', group: 'seasonal', plan: 1000, categoryIds: [gifts] },
  });
  const add = async (n: number, amount: number, description: string) => {
    const res = await r.post('/api/bank/transactions', {
      data: { accountId: account.id, date: day(n), amount, description, categoryId: gifts },
    });
    expect(res.ok()).toBe(true);
    return (await res.json()).id as number;
  };
  const visible = await add(5, -100, 'Kwiaty');
  const allegro = await add(17, -389.37, 'ALLEGRO zestaw klocków');
  const empik = await add(11, -129.99, 'EMPIK książka');
  return { ola, jan, account: account.id as number, gifts, visible, allegro, empik };
}

const hide = (p: Person, tx: number, hiddenFrom: number[], until: string | null = null) =>
  p.page.request.put(`/api/bank/transactions/${tx}/privacy`, { data: { hiddenFrom, until } });

test('a hidden purchase reaches nobody it is hidden from, on any route or in MCP', async ({
  browser,
  baseURL,
}) => {
  const h = await household(browser);
  expect((await hide(h.ola, h.allegro, [h.jan.id])).status()).toBe(204);
  expect((await hide(h.ola, h.empik, [h.jan.id])).status()).toBe(204);
  const tagged = await h.ola.page.request.patch(`/api/bank/transactions/${h.allegro}`, {
    data: { tags: ['NIESPODZIANKA'], note: 'SEKRET' },
  });
  expect(tagged.ok()).toBe(true);
  await sql('UPDATE bank_tx SET category_id = NULL, category_by = NULL WHERE id = $1', [h.empik]);

  const jan = h.jan.page.request;
  const month = `from=${day(1)}&to=${day(28)}`;
  const year = prev.slice(0, 4);
  const routes = [
    `/api/bank/transactions?${month}`,
    `/api/bank/transactions?q=allegro`,
    '/api/search?q=allegro',
    '/api/search?q=prezenty',
    `/api/bank/transactions?category=${h.gifts}`,
    '/api/bank/transactions?uncategorized=true',
    '/api/bank/transactions/proposals',
    '/api/bank/tags',
    `/api/bank/transactions/totals?${month}`,
    `/api/bank/transactions/totals?category=${h.gifts}`,
    '/api/bank/accounts',
    `/api/envelopes?month=${prev}`,
    `/api/envelopes/proposal?month=${prev}`,
    `/api/dashboard?day=${day(28)}`,
    `/api/reports/${year}?day=${day(28)}`,
    ...['wealth', 'flow', 'categories', 'year'].map(
      (tab) => `/api/reports/${year}/csv?tab=${tab}&day=${day(28)}`,
    ),
    `/api/bills?day=${day(28)}`,
    `/api/savings?day=${day(28)}`,
    `/api/savings/split?month=${prev}&day=${day(28)}`,
    '/api/account/export',
    '/api/bank/hidden',
    `/api/bank/personal?month=${prev}`,
  ];
  for (const url of routes) {
    const r = await jan.get(url);
    expect(r.status(), url).toBe(200);
    const text = await r.text();
    for (const secret of SECRETS) expect(text, `${url} shows ${secret}`).not.toContain(secret);
  }
  for (const id of [h.allegro, h.empik]) {
    expect((await jan.patch(`/api/bank/transactions/${id}`, { data: { categoryId: null } })).status()).toBe(
      404,
    );
    expect((await hide(h.jan, id, [])).status()).toBe(404);
    expect((await jan.post('/api/bank/transactions/bulk', { data: { ids: [id], tag: 'x' } })).status()).toBe(
      404,
    );
    const assign = await jan.post('/api/bank/transactions/assign', {
      data: { items: [{ id, categoryId: null }] },
    });
    expect(assign.status()).toBe(404);
  }
  const tagFilter = await json(jan, '/api/bank/transactions?tag=NIESPODZIANKA');
  expect(tagFilter.items).toEqual([]);
  // A rule Jan writes on the shared account still sorts the hidden purchase, but does not count it for him.
  await sql('UPDATE bank_accounts SET user_id = NULL WHERE id = $1', [h.account]);
  await sql('UPDATE bank_tx SET category_id = NULL, category_by = NULL WHERE id = $1', [h.allegro]);
  const rule = await jan.patch(`/api/bank/transactions/${h.visible}`, {
    data: { categoryId: h.gifts, rule: 'allegro' },
  });
  expect(await rule.json()).toEqual({ changed: 0 });
  const [sorted] = await sql<{ category_id: string }>('SELECT category_id FROM bank_tx WHERE id = $1', [
    h.allegro,
  ]);
  expect(Number(sorted.category_id)).toBe(h.gifts);

  const { token } = await (await jan.post('/api/auth/tokens', { data: { name: 'Agent' } })).json();
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/api/mcp', baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  for (const [name, args] of [
    ['search_bank_transactions', { from: day(1), to: day(28) }],
    ['search_bank_transactions', { q: 'empik' }],
    ['list_bank_accounts', {}],
    ['get_envelopes', { month: prev }],
    ['get_yearly_report', { year: Number(year) }],
  ] as const) {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0].text;
    for (const secret of SECRETS) expect(text, `${name} shows ${secret}`).not.toContain(secret);
  }
  await client.close();

  const personal = await json(jan, `/api/bank/personal?month=${prev}`);
  expect(personal.people).toEqual([{ userId: h.ola.id, name: 'Ola', amount: 519.36 }]);
  const before = new Date(`${prev}-01T00:00:00Z`);
  before.setUTCMonth(before.getUTCMonth() - 1);
  const empty = await json(jan, `/api/bank/personal?month=${before.toISOString().slice(0, 7)}`);
  expect(empty.people).toEqual([{ userId: h.ola.id, name: 'Ola', amount: 0 }]);

  const list = await json(jan, `/api/bank/transactions?${month}`);
  expect(list.items.map((t: { description: string; amount: number }) => [t.description, t.amount])).toEqual([
    ['Kwiaty', -100],
    ['Wydatki osobiste: Ola', -519.36],
  ]);
  const mine = await json(h.ola.page.request, '/api/bank/hidden');
  expect(mine.map((t: { description: string }) => t.description)).toEqual([
    'ALLEGRO zestaw klocków',
    'EMPIK książka',
  ]);
});

test('sums match for everyone and no envelope gives a hidden purchase away by a difference', async ({
  browser,
}) => {
  const h = await household(browser);
  const ola = h.ola.page.request;
  const jan = h.jan.page.request;
  const month = `from=${day(1)}&to=${day(28)}`;
  const gifts = (e: { envelopes: { name: string; spent: number }[] }) =>
    e.envelopes.find((x) => x.name === 'Prezenty')!.spent;

  const plain = await json(jan, `/api/envelopes?month=${prev}`);
  expect(gifts(plain)).toBe(619.36);
  await hide(h.ola, h.allegro, [h.jan.id]);

  const seenByOla = await json(ola, `/api/envelopes?month=${prev}`);
  const seenByJan = await json(jan, `/api/envelopes?month=${prev}`);
  expect(gifts(seenByOla)).toBe(619.36);
  expect(gifts(seenByJan)).toBe(229.99);
  expect(seenByJan.personal).toEqual([{ userId: h.ola.id, name: 'Ola', amount: 389.37 }]);
  expect(seenByJan.totals.expenses).toBe(seenByOla.totals.expenses);
  expect(seenByOla.personal).toEqual([{ userId: h.jan.id, name: 'Jan', amount: 0 }]);

  // Splitting the hidden purchase into another envelope's category changes nothing Jan sees.
  const categories: { id: number; name: string }[] = await json(ola, '/api/bank/categories');
  const other = categories.find((c) => c.name !== 'Prezenty')!.id;
  await ola.post('/api/envelopes', {
    data: { month: prev, name: 'Inne', group: 'seasonal', plan: 500, categoryIds: [other] },
  });
  const beforeSplit = await json(jan, `/api/envelopes?month=${prev}`);
  const split = await ola.patch(`/api/bank/transactions/${h.allegro}`, {
    data: {
      split: [
        { categoryId: h.gifts, amount: -289.37 },
        { categoryId: other, amount: -100 },
      ],
    },
  });
  expect(split.ok()).toBe(true);
  const afterSplit = await json(jan, `/api/envelopes?month=${prev}`);
  expect(afterSplit.envelopes).toEqual(beforeSplit.envelopes);
  expect(afterSplit.totals).toEqual(beforeSplit.totals);
  expect(afterSplit.personal).toEqual(beforeSplit.personal);

  // Every envelope Jan sees, and their total, is the same as without the purchase at all.
  await sql('DELETE FROM bank_tx WHERE id = $1', [h.allegro]);
  const without = await json(jan, `/api/envelopes?month=${prev}`);
  expect(afterSplit.envelopes).toEqual(without.envelopes);
  expect(afterSplit.totals.spent).toBe(without.totals.spent);
  expect(afterSplit.totals.unassigned).toBe(without.totals.unassigned);

  const totals = await json(jan, `/api/bank/transactions/totals?${month}`);
  expect(totals.expenses).toBe(229.99);
});

test('a purchase hidden until a day shows up by itself on that day', async ({ browser }) => {
  const h = await household(browser);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  expect((await hide(h.ola, h.allegro, [h.jan.id], tomorrow)).status()).toBe(204);
  const jan = h.jan.page.request;
  const search = () => json(jan, '/api/bank/transactions?q=allegro');
  expect((await search()).total).toBe(0);
  const personal = await json(jan, '/api/bank/transactions?q=osobiste');
  expect(personal.total).toBe(1);
  expect(personal.items[0].id).not.toBe(-h.allegro);
  const listed = await json(h.ola.page.request, `/api/bank/transactions?q=allegro`);
  expect(listed.items[0].privacy).toMatchObject({ byId: h.ola.id, until: tomorrow, from: [{ name: 'Jan' }] });

  await sql('UPDATE tx_hidden SET until = current_date WHERE tx_id = $1', [h.allegro]);
  const shown = await search();
  expect(shown.items.map((t: { description: string }) => t.description)).toEqual(['ALLEGRO zestaw klocków']);
  expect(shown.items[0].privacy).toBeNull();
  expect((await json(jan, `/api/bank/personal?month=${prev}`)).people[0].amount).toBe(0);
});

test('only the person who hid a purchase changes who sees it, and only an expense hides', async ({
  browser,
}) => {
  const h = await household(browser);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  expect((await hide(h.ola, h.allegro, [h.jan.id], yesterday)).status()).toBe(400);
  expect((await hide(h.ola, h.allegro, [h.ola.id])).status()).toBe(404);
  const outsider = await person(browser, 'Ewa');
  expect((await hide(h.ola, h.allegro, [outsider.id])).status()).toBe(404);
  expect((await hide(outsider, h.allegro, [])).status()).toBe(404);

  const income = await h.ola.page.request.post('/api/bank/transactions', {
    data: { accountId: h.account, date: day(3), amount: 50, description: 'Zwrot' },
  });
  expect((await hide(h.ola, (await income.json()).id, [h.jan.id])).status()).toBe(400);

  // Jan may change the shared account, but not undo what Ola hid on it.
  await sql('UPDATE bank_accounts SET user_id = NULL WHERE id = $1', [h.account]);
  const third = await person(browser, 'Kuba');
  await joinHousehold(third.page, h.ola.householdId, 'manager');
  await hide(h.ola, h.allegro, [third.id]);
  expect((await hide(h.jan, h.allegro, [])).status()).toBe(403);
  expect((await hide(h.ola, h.allegro, [])).status()).toBe(204);
  expect((await json(third.page.request, '/api/bank/transactions?q=allegro')).total).toBe(1);
});

test('new purchases of a chosen category hide by themselves', async ({ browser }) => {
  const h = await household(browser);
  const ola = h.ola.page.request;
  expect((await json(ola, '/api/bank/hide-rule')).categoryId).toBe(h.gifts);
  const set = await ola.put('/api/bank/hide-rule', {
    data: { on: true, categoryId: h.gifts, hiddenFrom: [h.jan.id], days: 14 },
  });
  expect(set.status()).toBe(204);
  const r = await ola.post('/api/bank/transactions', {
    data: {
      accountId: h.account,
      date: day(20),
      amount: -59,
      description: 'LEGO sklep',
      categoryId: h.gifts,
    },
  });
  const id = (await r.json()).id;
  const [row] = await sql<{ until: string }>(
    `SELECT to_char(until, 'YYYY-MM-DD') AS until FROM tx_hidden WHERE tx_id = $1 AND user_id = $2`,
    [id, h.jan.id],
  );
  const until = new Date(`${day(20)}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + 14);
  expect(row.until).toBe(until.toISOString().slice(0, 10));

  await ola.put('/api/bank/hide-rule', { data: { on: true, categoryId: h.gifts, hiddenFrom: [h.jan.id] } });
  const later = await ola.post('/api/bank/transactions', {
    data: {
      accountId: h.account,
      date: day(21),
      amount: -20,
      description: 'LEGO drugi',
      categoryId: h.gifts,
    },
  });
  expect((await json(h.jan.page.request, '/api/bank/transactions?q=drugi')).total).toBe(0);
  await h.ola.page.goto('/household');
  await expect(h.ola.page.getByLabel('Odkryj', { exact: true })).toHaveValue('');
  expect((await later.json()).id).toBeGreaterThan(id);
  await ola.put('/api/bank/hide-rule', { data: { on: false } });
  expect((await json(ola, '/api/bank/hide-rule')).on).toBe(false);
});

test('a rule never hides a purchase from the person who adds it', async ({ browser }) => {
  const h = await household(browser);
  await sql('UPDATE bank_accounts SET user_id = NULL WHERE id = $1', [h.account]);
  await h.ola.page.request.put('/api/bank/hide-rule', {
    data: { on: true, categoryId: h.gifts, hiddenFrom: [h.jan.id] },
  });
  const jan = h.jan.page.request;
  const r = await jan.post('/api/bank/transactions', {
    data: {
      accountId: h.account,
      date: day(22),
      amount: -75,
      description: 'Perfumy dla Oli',
      categoryId: h.gifts,
    },
  });
  expect(r.ok()).toBe(true);
  const { id } = await r.json();
  expect(await sql('SELECT 1 FROM tx_hidden WHERE tx_id = $1', [id])).toHaveLength(0);
  expect((await json(jan, '/api/bank/transactions?q=perfumy')).total).toBe(1);
  expect((await hide(h.jan, id, [h.ola.id])).status()).toBe(204);
  expect((await json(h.ola.page.request, '/api/bank/transactions?q=perfumy')).total).toBe(0);
});

test('Ola hides a gift in the transaction panel and Jan sees only her monthly sum @phone', async ({
  browser,
}) => {
  const h = await household(browser);
  const viewport = test.info().project.use.viewport;
  if (viewport) for (const p of [h.ola.page, h.jan.page]) await p.setViewportSize(viewport);
  const month = `/transactions?from=${day(1)}&to=${day(28)}`;

  const ola = h.ola.page;
  await ola.goto(month);
  await ola.getByRole('button', { name: 'Szczegóły: ALLEGRO zestaw klocków' }).click();
  const panel = ola.getByRole('dialog', { name: 'Transakcja' });
  await panel.getByRole('group', { name: 'Kto widzi' }).getByLabel('Jan').uncheck();
  await expect(panel.getByText('Wydatki osobiste: Ola')).toBeVisible();
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel).toBeHidden();
  await expect(ola.getByText('ukryta przed: Jan')).toBeVisible();

  const jan = h.jan.page;
  await jan.goto(month);
  await expect(jan.getByRole('rowheader', { name: 'Wydatki osobiste: Ola' })).toBeVisible();
  await expect(jan.getByText('ALLEGRO')).toHaveCount(0);
  await expect(jan.getByText('Kwiaty').first()).toBeVisible();
});
