import { expect, test } from '@playwright/test';
import { signUp, upload, xtbFile } from './helpers';

const READS = [
  'auth/me',
  'auth/tokens',
  'imports',
  'investments/portfolio',
  'investments/series',
  'investments/series?real=1',
  'investments/operations',
  'investments/search?q=ab',
  'loans',
  'loans/1',
  'loans/1/simulate?amount=100',
];

test('nothing is readable without signing in', async ({ request }) => {
  for (const url of READS) expect((await request.get(`/api/${url}`)).status(), url).toBe(401);
  expect((await request.post('/api/mcp', { data: {} })).status()).toBe(401);
});

test('one user cannot see or change what belongs to another', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  await signUp(a);
  await signUp(b);
  const mine = await (
    await upload(
      a.request,
      xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]),
    )
  ).json();
  const op = (await (await a.request.get('/api/investments/operations')).json()).items[0];

  expect((await (await b.request.get('/api/investments/operations')).json()).total).toBe(0);
  expect(
    (await (await b.request.get(`/api/investments/operations?account=${mine.accountId}`)).json()).total,
  ).toBe(0);
  expect(
    (await (await b.request.get(`/api/investments/series?account=${mine.accountId}`)).json()).dates,
  ).toEqual([]);
  expect(
    (await (await b.request.get(`/api/investments/series?account=${mine.accountId}&real=1`)).json()).dates,
  ).toEqual([]);
  expect((await b.request.delete(`/api/imports/${mine.id}`)).status()).toBe(404);
  expect((await b.request.delete(`/api/investments/operations/${op.id}`)).status()).toBe(404);
  expect(
    (await b.request.patch(`/api/investments/accounts/${mine.accountId}`, { data: { name: 'x' } })).status(),
  ).toBe(404);
  expect(
    (
      await b.request.patch(`/api/investments/instruments/${op.instrumentId}`, { data: { yahooSymbol: 'X' } })
    ).status(),
  ).toBe(404);
  const add = await b.request.post('/api/investments/operations', {
    data: { accountId: mine.accountId, items: [{ type: 'deposit', date: '2024-01-02', amount: 1 }] },
  });
  expect(add.status()).toBe(404);
  await a.close();
  await b.close();
});

test('one user cannot see or change the loans of another', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  await signUp(a);
  await signUp(b);
  const loan = await (
    await a.request.post('/api/loans', {
      data: { name: 'Dom', amount: 1000, firstDue: '2024-01-15', months: 12, rate: 5, kind: 'equal' },
    })
  ).json();
  const event = await (
    await a.request.post(`/api/loans/${loan.id}/events`, {
      data: { type: 'rate', date: '2024-06-01', rate: 6 },
    })
  ).json();

  expect(await (await b.request.get('/api/loans')).json()).toEqual([]);
  expect((await b.request.get(`/api/loans/${loan.id}`)).status()).toBe(404);
  expect((await b.request.get(`/api/loans/${loan.id}/simulate?amount=100`)).status()).toBe(404);
  expect(
    (
      await b.request.post(`/api/loans/${loan.id}/events`, {
        data: { type: 'rate', date: '2024-06-01', rate: 1 },
      })
    ).status(),
  ).toBe(404);
  expect((await b.request.delete(`/api/loans/${loan.id}/events/${event.id}`)).status()).toBe(404);
  expect((await b.request.delete(`/api/loans/${loan.id}`)).status()).toBe(404);
  expect((await (await a.request.get(`/api/loans/${loan.id}`)).json()).events).toHaveLength(1);
  await a.close();
  await b.close();
});

test('requests forged by another site are refused', async ({ page }) => {
  await signUp(page);
  const r = await page.request.post('/api/auth/tokens', {
    data: { name: 'x' },
    headers: { Origin: 'https://evil.example' },
  });
  expect(r.status()).toBe(403);
});

test('guessing a password gets blocked', async ({ request }) => {
  const email = `block-${Date.now()}@example.com`;
  await request.post('/api/auth/register', { data: { email, password: 'correct-horse', name: 'T' } });
  for (let i = 0; i < 5; i++) await request.post('/api/auth/login', { data: { email, password: 'wrong' } });
  const r = await request.post('/api/auth/login', { data: { email, password: 'correct-horse' } });
  expect(r.status()).toBe(401);
  expect((await r.json()).message).toContain('Za dużo');
});

test('list parameters are checked', async ({ page }) => {
  await signUp(page);
  for (const q of [
    'sort=password',
    'page=0',
    'pageSize=9999',
    'type=nonsense',
    'unknown=1',
    "from=2024-01-01'--",
  ]) {
    expect((await page.request.get(`/api/investments/operations?${q}`)).status(), q).toBe(400);
  }
});
