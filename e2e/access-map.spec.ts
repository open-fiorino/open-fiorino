import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { ROUTES, type RouteAccess, type Table, TOOLS } from '../apps/api/src/testing/access-map';
import { apiToken, joinHousehold, mbankFile, mcp, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

/** Every route and MCP tool of `access-map.ts`, sent the way an attacker would. */

const ROUTE_LIST = Object.entries(ROUTES).map(([key, access]) => {
  const [method, path] = key.split(' ');
  return { key, method, path, access };
});

function url(path: string, r: RouteAccess, ids: Partial<Record<Table, number>> = {}): string {
  const filled = path.replace(/:(\w+)/g, (_, p: string) => {
    const table = r.ids?.[p];
    return String((table && ids[table]) ?? r.values?.[p] ?? 1);
  });
  return r.query ? `${filled}?${r.query}` : filled;
}

const send = (request: APIRequestContext, method: string, path: string, body: unknown = {}) =>
  request.fetch(path, { method, ...(method === 'GET' ? {} : { data: body }) });

test('no route but the public ones opens without a login', async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  for (const r of ROUTE_LIST.filter((x) => x.access.login !== 'public')) {
    expect((await send(request, r.method, url(r.path, r.access))).status(), r.key).toBe(401);
  }
  await request.dispose();
});

test('the session cookie does not open MCP and a token does not open the screens', async ({
  page,
  playwright,
  baseURL,
}) => {
  await signUp(page);
  const token = await apiToken(page.request);
  for (const r of ROUTE_LIST.filter((x) => x.access.login === 'token')) {
    expect((await send(page.request, r.method, url(r.path, r.access))).status(), r.key).toBe(401);
  }
  const agent = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
  for (const r of ROUTE_LIST.filter((x) => x.access.login === 'session')) {
    expect((await send(agent, r.method, url(r.path, r.access))).status(), r.key).toBe(401);
  }
  await agent.dispose();
});

async function member(page: Page, householdId: number, role: 'importer' | 'viewer' | 'child') {
  await signUp(page);
  await joinHousehold(page, householdId, role);
}

test('the route guard keeps each role to what the map allows', async ({ browser }) => {
  const [owner, importer, viewer, child] = await Promise.all([1, 2, 3, 4].map(() => browser.newPage()));
  await signUp(owner);
  const { householdId } = await (await owner.request.get('/api/auth/me')).json();
  await member(importer, householdId, 'importer');
  await member(viewer, householdId, 'viewer');
  await member(child, householdId, 'child');

  for (const r of ROUTE_LIST.filter((x) => x.access.login === 'session')) {
    const path = url(r.path, r.access);
    const refused: Page[] = [];
    if (r.access.roles === 'default' && r.method !== 'GET') refused.push(importer, viewer, child);
    if (r.access.roles === 'importers') refused.push(viewer, child);
    if (r.access.roles === 'owner') refused.push(importer, viewer, child);
    if (r.access.roles === 'adults') refused.push(child);
    for (const p of refused) expect((await send(p.request, r.method, path)).status(), r.key).toBe(403);
  }
});

const own = async <T>(page: Page, method: string, path: string, data?: unknown): Promise<T> => {
  const r = await send(page.request, method, path, data);
  expect(r.ok(), `${method} ${path}: ${await r.text()}`).toBe(true);
  return (r.status() === 204 ? undefined : await r.json()) as T;
};

/** One row of every table in the map, all in the household of `page`. */
async function seed(page: Page): Promise<Partial<Record<Table, number>>> {
  await signUp(page);
  const me = await own<{ id: number; householdId: number }>(page, 'GET', '/api/auth/me');
  await upload(
    page.request,
    xtbFile([
      ['deposit', null, '2024-01-02', 1000, 'Wpłata'],
      ['Stock purchase', 'CDR.PL', '2024-01-03', -100, 'OPEN BUY 1 @ 100'],
    ]),
  );
  await uploadBank(page.request, mbankFile([['2024-02-01', 'Zakupy', 'Sklep Przykład', -20]]));
  const categories = await own<{ id: number }[]>(page, 'GET', '/api/bank/categories');
  const tx = await own<{ items: { id: number }[] }>(page, 'GET', '/api/bank/transactions');
  await own(page, 'PATCH', `/api/bank/transactions/${tx.items[0].id}`, {
    categoryId: categories[0].id,
    rule: 'sklep przykład',
  });
  await apiToken(page.request);
  const loan = await own<{ id: number }>(page, 'POST', '/api/loans', {
    name: 'Kredyt Oli',
    amount: 1000,
    firstDue: '2024-01-15',
    months: 12,
    rate: 5,
    kind: 'equal',
  });
  await own(page, 'POST', `/api/loans/${loan.id}/events`, { type: 'rate', date: '2024-06-01', rate: 6 });
  await own(page, 'POST', '/api/envelopes', {
    month: '2026-12',
    name: 'Jedzenie',
    group: 'fixed',
    plan: 100,
  });
  await own(page, 'POST', '/api/savings/jars', {
    name: 'Wakacje',
    target: 1000,
    monthly: 100,
    due: '2027-06',
  });
  await own(page, 'POST', '/api/bills', {
    name: 'Prąd',
    amount: 100,
    cycle: 'monthly',
    anchor: '2026-12-10',
  });
  const firm = await own<{ id: number }>(page, 'POST', '/api/businesses', {
    name: 'JDG',
    accountId: null,
    tax: 'linear',
    zus: 'full',
    vat: 'monthly',
  });
  await own(page, 'POST', `/api/businesses/${firm.id}/leases`, {
    name: 'Auto',
    lessor: 'Leasing',
    firstDue: '2025-06-15',
    months: 36,
    installment: 1000,
  });
  await own(page, 'POST', '/api/reminders', { title: 'Zapłacić', day: '2026-12-30' });
  await own(page, 'POST', '/api/feedback', { kind: 'idea', title: 'Prywatny pomysł', public: false });
  await own(page, 'POST', '/api/mail/passwords', { name: 'Bank', password: 'pdf-password' });
  await own(page, 'POST', '/api/household/invites', { email: `${randomUUID()}@example.com`, role: 'viewer' });
  await own(page, 'POST', '/api/chat/consent');
  await own(page, 'POST', '/api/chat/ask', { question: 'Ile wydałem?' });

  const ids: Partial<Record<Table, number>> = {};
  const tables = new Set(
    [...Object.values(ROUTES), ...Object.values(TOOLS)].flatMap((r) => Object.values(r.ids ?? {})),
  );
  for (const table of tables) {
    const [row] = await sql<{ id: string | null }>(`SELECT max(id) AS id FROM ${table}`);
    expect(row.id, `nothing in ${table}`).not.toBeNull();
    ids[table as Table] = Number(row.id);
  }
  ids.users = me.id;
  ids.loans = loan.id;
  // Other tests may post public feedback at the same time; only Ola's own is private for sure.
  const [feedback] = await sql<{ id: string }>('SELECT max(id) AS id FROM feedback WHERE user_id = $1', [
    me.id,
  ]);
  ids.feedback = Number(feedback.id);
  return ids;
}

test('no route takes the ids of another household', async ({ browser }) => {
  test.setTimeout(90_000);
  const [ola, jan] = await Promise.all([browser.newPage(), browser.newPage()]);
  const ids = await seed(ola);
  // Jan signs up after the seed, so every id taken above belongs to someone else.
  await signUp(jan);
  for (const r of ROUTE_LIST.filter((x) => x.access.ids)) {
    const res = await send(jan.request, r.method, url(r.path, r.access, ids), r.access.body ?? {});
    // Deleting what is not yours may answer like deleting nothing, as long as the row stays (checked below).
    const allowed = r.method === 'DELETE' ? [204, 403, 404] : [403, 404];
    expect.soft(allowed, `${r.key}: ${res.status()} ${await res.text()}`).toContain(res.status());
  }
  for (const [table, id] of Object.entries(ids)) {
    expect.soft(await sql(`SELECT 1 FROM ${table} WHERE id = $1`, [id]), `${table} ${id}`).toHaveLength(1);
  }
  expect((await ola.request.get(`/api/loans/${ids.loans}`)).ok()).toBe(true);
});

test('no MCP tool takes the ids of another household', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const [ola, jan] = await Promise.all([browser.newPage(), browser.newPage()]);
  const ids = await seed(ola);
  await signUp(jan);
  const agent = await mcp(baseURL!, await apiToken(jan.request));
  for (const [name, t] of Object.entries(TOOLS).filter(([, x]) => x.ids)) {
    const foreign = Object.fromEntries(Object.entries(t.ids!).map(([arg, table]) => [arg, ids[table!]]));
    const r = await agent.call(name, { ...t.args, ...foreign, dryRun: true });
    const text = JSON.stringify(r.data);
    if (t.writes) expect.soft(r.error, `${name}: ${text}`).toBe(true);
    // A tool that reads may answer with an empty list instead of an error, but never with what Ola has.
    expect.soft(text, name).not.toMatch(/Kredyt Oli|CDR|Sklep Przykład/);
  }
  await agent.client.close();
});
