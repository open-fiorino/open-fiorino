import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { addDays } from '../apps/api/src/common/dates';
import {
  apiToken,
  joinHousehold,
  mbankFile,
  setLevel,
  signUp,
  sql,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';

interface Screen {
  off: boolean;
  points: number;
  crest: { level: number };
  streaks: { id: string; on: boolean; done: number; missed: number[]; home: boolean }[];
  badges: { id: string; levels: (string | null)[]; before: boolean; home: boolean; private: boolean }[];
}
const screen = async (r: APIRequestContext): Promise<Screen> => {
  const answer = await r.get('/api/badges');
  expect(answer.status()).toBe(200);
  return answer.json();
};
const earned = (s: Screen) => s.badges.filter((b) => b.levels[0]).map((b) => b.id);
const today = new Date().toISOString().slice(0, 10);

const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);

async function person(
  browser: Browser,
  name: string,
): Promise<{ page: Page; id: number; householdId: number }> {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  await page.request.patch('/api/auth/me', { data: { name } });
  const me = await (await page.request.get('/api/auth/me')).json();
  return { page, id: me.id, householdId: me.householdId };
}

test('a file from a broker brings past badges with their days, once', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  expect(await (await r.get('/api/badges/news')).json()).toEqual({ first: true, items: [] });
  expect(earned(await screen(r))).toEqual([]);

  expect((await upload(r, XTB)).ok()).toBe(true);
  await expect
    .poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const got = await screen(r);
  expect(earned(got)).toEqual(
    expect.arrayContaining(['firstStep', 'brokerAccount', 'firstPurchase', 'investingYears', 'longDistance']),
  );
  const on = (id: string) => got.badges.find((b) => b.id === id)!.levels;
  expect(on('firstPurchase')).toEqual(['2020-01-02']);
  expect(on('investingYears')).toEqual(['2021-01-02', '2025-01-02', null]);
  expect(on('longDistance')).toEqual(['2025-01-02']);
  expect(got.crest.level).toBeGreaterThan(1);
  expect(got.streaks.find((s) => s.id === 'orchard')).toMatchObject({ done: 1, on: true });

  // Asked again, sent again or with the account gone: nothing is added twice and nothing is taken back.
  const rows = () =>
    sql(
      'SELECT badge, level FROM badge_awards a JOIN users u ON u.household_id = a.household_id WHERE u.id = $1',
      [me],
    );
  const me = (await (await r.get('/api/auth/me')).json()).id;
  const before = await rows();
  await upload(r, XTB);
  expect(await screen(r)).toEqual(got);
  expect(await rows()).toEqual(before);
  const [account] = (await (await r.get('/api/investments/portfolio')).json()).accounts;
  expect((await r.delete(`/api/investments/accounts/${account.id}`)).ok()).toBe(true);
  expect(earned(await screen(r))).toEqual(earned(got));
});

test('news tell of new badges once, and the first time in one go', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, XTB);
  const news = async () => (await r.get('/api/badges/news')).json();
  // The first news wait for the prices, so results do not come as a second wave.
  await expect.poll(async () => (await news()).items.length).toBeGreaterThan(3);
  expect((await news()).first).toBe(true);
  expect((await r.post('/api/badges/seen')).status()).toBe(204);
  expect(await news()).toEqual({ first: false, items: [] });
  await r.post('/api/savings/jars', {
    data: {
      name: 'Rower',
      target: 2000,
      monthly: 200,
      due: `${Number(today.slice(0, 4)) + 1}-06`,
      initial: 0,
    },
  });
  expect(await news()).toEqual({ first: false, items: [{ id: 'goalWithDate', level: 1, home: false }] });
});

test('private badges of one person never reach another, in any answer', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'owner');
  await upload(ola.page.request, XTB);
  const hers = await screen(ola.page.request);
  expect(earned(hers)).toContain('brokerAccount');
  const his = await screen(jan.page.request);
  expect(earned(his).filter((id) => ['brokerAccount', 'firstPurchase', 'firstStep'].includes(id))).toEqual(
    [],
  );
  expect(earned(his)).toContain('betterTogether');
  expect(his.points).toBeLessThan(hers.points);
  const copy = await (await jan.page.request.get('/api/account/export')).text();
  expect(copy).toContain('betterTogether');
  expect(copy).not.toContain('brokerAccount');
  expect(await (await jan.page.request.get('/api/badges/news')).text()).not.toContain('brokerAccount');
  const token = await apiToken(jan.page.request, 'read');
  expect(token).toBeTruthy();
});

test('badges of the home come only from what every adult sees', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'owner');
  const file = mbankFile([[addDays(today, -40), 'Premia', 'Firma Przykład', 150_000, 150_000]]);
  expect((await uploadBank(ola.page.request, file)).ok()).toBe(true);
  const [account] = await (await ola.page.request.get('/api/bank/accounts')).json();
  await setLevel(jan.id, 'bank', account.id, 'hidden');
  await ola.page.request.patch(`/api/bank/accounts/${account.id}`, { data: { name: 'Moje' } });
  const secret = ['tenThousand', 'hundredThousand', 'sharedFuture'];
  expect(earned(await screen(ola.page.request)).filter((id) => secret.includes(id))).toEqual([]);
  expect(earned(await screen(jan.page.request)).filter((id) => secret.includes(id))).toEqual([]);

  await setLevel(jan.id, 'bank', account.id, 'full');
  await ola.page.request.patch(`/api/bank/accounts/${account.id}`, { data: { name: 'Nasze' } });
  expect(earned(await screen(jan.page.request))).toContain('hundredThousand');
});

test('who joins later sees earlier badges of the home without points; a child sees no private ones', async ({
  browser,
}) => {
  const [ola, ewa, kuba] = [
    await person(browser, 'Ola'),
    await person(browser, 'Ewa'),
    await person(browser, 'Kuba'),
  ];
  const file = mbankFile([[addDays(today, -40), 'Premia', 'Firma Przykład', 15_000, 15_000]]);
  await uploadBank(ola.page.request, file);
  await ola.page.request.get('/api/account/export');
  expect(earned(await screen(ola.page.request))).toEqual(expect.arrayContaining(['tenThousand', 'backup']));

  await joinHousehold(ewa.page, ola.householdId, 'viewer');
  await joinHousehold(kuba.page, ola.householdId, 'child');
  const later = await screen(ewa.page.request);
  const backup = later.badges.find((b) => b.id === 'backup')!;
  expect(backup).toMatchObject({ before: true });
  expect(later.points).toBe(later.badges.some((b) => b.id === 'betterTogether' && b.levels[0]) ? 10 : 0);

  const child = await screen(kuba.page.request);
  expect(child.badges.filter((b) => b.home && b.private)).toEqual([]);
  expect(earned(child)).toContain('backup');
  expect(child.streaks).toEqual([]);
});

test('a home does not see badges of another home', async ({ browser }) => {
  const [ola, obcy] = [await person(browser, 'Ola'), await person(browser, 'Obcy')];
  await upload(ola.page.request, XTB);
  await screen(ola.page.request);
  expect(earned(await screen(obcy.page.request))).toEqual([]);
});

test('streaks to choose and switching it all off are kept for the person alone', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'viewer');
  const r = jan.page.request;
  expect((await screen(r)).streaks.find((s) => s.id === 'sun')!.on).toBe(false);
  expect((await r.patch('/api/badges/prefs', { data: { streaks: ['sun'] } })).ok()).toBe(true);
  expect((await screen(r)).streaks.find((s) => s.id === 'sun')!.on).toBe(true);
  expect((await r.patch('/api/badges/prefs', { data: { streaks: ['nothing'] } })).status()).toBe(400);
  await r.patch('/api/badges/prefs', { data: { off: true } });
  expect(await screen(r)).toEqual({ off: true });
  expect(await (await r.get('/api/badges/news')).json()).toEqual({ first: false, items: [] });
  expect((await screen(ola.page.request)).off).toBe(false);
});

test('a person whose access was withdrawn and given back keeps points and badges', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  const { email } = await (await jan.page.request.get('/api/auth/me')).json();
  await joinHousehold(jan.page, ola.householdId, 'importer');
  await upload(jan.page.request, XTB);
  const before = await screen(jan.page.request);
  expect(before.points).toBeGreaterThan(0);
  const members = `/api/household/members/${jan.id}`;
  expect((await ola.page.request.post(`${members}/revoke`)).ok()).toBe(true);
  expect((await jan.page.request.get('/api/badges')).status()).toBe(401);
  // The home goes on without them.
  await ola.page.request.get('/api/account/export');
  await screen(ola.page.request);
  expect((await ola.page.request.post(`${members}/restore`)).ok()).toBe(true);
  expect(
    (await jan.page.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } })).ok(),
  ).toBe(true);
  const after = await screen(jan.page.request);
  expect(after.points).toBeGreaterThanOrEqual(before.points);
  expect(earned(after)).toEqual(expect.arrayContaining(earned(before)));
});
