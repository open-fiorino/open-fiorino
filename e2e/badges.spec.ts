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
  level: number | null;
  rules:
    { id: string; met: string | null; now: { known: boolean; met?: boolean }; closest: boolean }[] | null;
  moments: { id: string; level: number; on: string; home: boolean; private: boolean }[];
}
const streaks = async (r: APIRequestContext): Promise<{ id: string; done: number }[]> =>
  (await (await r.get('/api/badges/signs')).json()).streaks;
const screen = async (r: APIRequestContext): Promise<Screen> => {
  const answer = await r.get('/api/badges');
  expect(answer.status()).toBe(200);
  return answer.json();
};
const moments = (s: Screen) => s.moments.map((m) => m.id);
const today = new Date().toISOString().slice(0, 10);

const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);
const synced = (r: APIRequestContext) =>
  expect.poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing).toBe(false);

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

test('a file from a broker brings the rules and the moments of the past with their days, once', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  expect(await (await r.get('/api/badges/news')).json()).toEqual({ first: true, level: 1, items: [] });
  const empty = await screen(r);
  expect(empty).toMatchObject({ level: 1, moments: [] });
  expect(empty.rules!.map((x) => x.id)).toEqual([
    'safetyCushion',
    'regularity',
    'futureAccount',
    'spreadRisk',
    'patience',
  ]);

  expect((await upload(r, XTB)).ok()).toBe(true);
  await synced(r);
  const got = await screen(r);
  const rule = (id: string) => got.rules!.find((x) => x.id === id)!;
  // Held since 2020: three years were reached in 2023, and it counts for good.
  expect(rule('patience')).toMatchObject({ met: '2023-01-02', now: { known: true, met: true } });
  expect(rule('regularity')).toMatchObject({ met: null, now: { known: true, met: false } });
  expect(rule('safetyCushion')).toMatchObject({ met: null, now: { known: false } });
  expect(got.level).toBe(2);
  expect(got.rules!.filter((x) => x.closest).map((x) => x.id)).toEqual(['spreadRisk']);
  expect(moments(got)).toEqual(expect.arrayContaining(['firstPurchase', 'investingYears']));
  expect(got.moments.find((m) => m.id === 'firstPurchase')!.on).toBe('2020-01-02');
  expect(got.moments.filter((m) => m.id === 'investingYears').map((m) => m.on)).toEqual([
    '2025-01-02',
    '2021-01-02',
  ]);
  expect(got.moments.map((m) => m.on)).toEqual(
    got.moments
      .map((m) => m.on)
      .toSorted()
      .reverse(),
  );
  const theStreaks = await streaks(r);
  expect(theStreaks.find((s) => s.id === 'orchard')).toMatchObject({ done: 1 });
  expect(theStreaks.map((s) => s.id)).toEqual(['city', 'orchard', 'bridge']);

  // Asked again, sent again or with the account gone: nothing is added twice and nothing is taken back.
  const me = (await (await r.get('/api/auth/me')).json()).id;
  const rows = () =>
    sql(
      'SELECT badge, level FROM badge_awards a JOIN users u ON u.household_id = a.household_id WHERE u.id = $1 ORDER BY 1, 2',
      [me],
    );
  const before = await rows();
  await upload(r, XTB);
  expect(await screen(r)).toEqual(got);
  expect(await rows()).toEqual(before);
  const [account] = (await (await r.get('/api/investments/portfolio')).json()).accounts;
  expect((await r.delete(`/api/investments/accounts/${account.id}`)).ok()).toBe(true);
  const after = await screen(r);
  expect(after.level).toBe(2);
  expect(after.rules!.find((x) => x.id === 'patience')!.met).toBe('2023-01-02');
  expect(moments(after)).toEqual(moments(got));
});

test('news tell of what is new once, and the first time in one quiet message', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, XTB);
  const news = async () => (await r.get('/api/badges/news')).json();
  // The first news wait for the prices, so results do not come as a second wave.
  await expect.poll(async () => (await news()).items.length).toBeGreaterThan(2);
  const first = await news();
  expect(first).toMatchObject({ first: true, level: 2 });
  expect(first.items).toContainEqual({ kind: 'rule', id: 'patience', level: 1, home: false });
  expect((await r.post('/api/badges/seen')).status()).toBe(204);
  expect(await news()).toEqual({ first: false, level: 2, items: [] });
  await r.post('/api/savings/jars', {
    data: {
      name: 'Rower',
      target: 2000,
      monthly: 200,
      due: `${Number(today.slice(0, 4)) + 1}-06`,
      initial: 0,
    },
  });
  // A jar with a date was a badge once; now it is nothing to hear of.
  expect(await news()).toEqual({ first: false, level: 2, items: [] });
});

test('rules and private moments of one person never reach another, in any answer', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'owner');
  await upload(ola.page.request, XTB);
  await synced(ola.page.request);
  const hers = await screen(ola.page.request);
  expect(hers.level).toBe(2);
  const his = await screen(jan.page.request);
  expect(his.level).toBe(1);
  expect(his.rules!.filter((x) => x.met)).toEqual([]);
  expect(his.rules!.find((x) => x.id === 'patience')!.now).toEqual({
    known: true,
    met: false,
    share: 0,
  });
  expect(moments(his)).toEqual(['betterTogether']);
  const copy = await (await jan.page.request.get('/api/account/export')).text();
  expect(copy).toContain('betterTogether');
  expect(copy).not.toContain('firstPurchase');
  expect(copy).not.toContain('2023-01-02');
  expect(await (await jan.page.request.get('/api/badges/news')).text()).not.toContain('patience');
  expect(await apiToken(jan.page.request, 'read')).toBeTruthy();
});

test('what the home earns comes only from what every adult sees', async ({ browser }) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'owner');
  const file = mbankFile([[addDays(today, -40), 'Premia', 'Firma Przykład', 150_000, 150_000]]);
  expect((await uploadBank(ola.page.request, file)).ok()).toBe(true);
  const [account] = await (await ola.page.request.get('/api/bank/accounts')).json();
  await setLevel(jan.id, 'bank', account.id, 'hidden');
  await ola.page.request.patch(`/api/bank/accounts/${account.id}`, { data: { name: 'Moje' } });
  const secret = ['tenThousand', 'hundredThousand'];
  expect(moments(await screen(ola.page.request)).filter((id) => secret.includes(id))).toEqual([]);
  expect(moments(await screen(jan.page.request)).filter((id) => secret.includes(id))).toEqual([]);

  await setLevel(jan.id, 'bank', account.id, 'full');
  await ola.page.request.patch(`/api/bank/accounts/${account.id}`, { data: { name: 'Nasze' } });
  const now = await screen(jan.page.request);
  expect(moments(now)).toContain('hundredThousand');
  expect(now.moments.find((m) => m.id === 'hundredThousand')).toMatchObject({ home: true, private: true });
});

test('a child sees open moments of the home only: no rules, no streaks, nothing private', async ({
  browser,
}) => {
  const [ola, kuba] = [await person(browser, 'Ola'), await person(browser, 'Kuba')];
  await uploadBank(
    ola.page.request,
    mbankFile([[addDays(today, -40), 'Premia', 'Firma Przykład', 15_000, 15_000]]),
  );
  expect(moments(await screen(ola.page.request))).toContain('tenThousand');
  await joinHousehold(kuba.page, ola.householdId, 'child');
  // A change in the home works it out anew.
  await ola.page.request.patch('/api/auth/me', { data: { name: 'Ola' } });
  const child = await screen(kuba.page.request);
  expect(child).toMatchObject({ level: null, rules: null });
  expect(await streaks(kuba.page.request)).toEqual([]);
  expect(moments(child)).toContain('betterTogether');
  expect(child.moments.filter((m) => m.private)).toEqual([]);
  expect(await (await kuba.page.request.get('/api/badges/news')).json()).toMatchObject({ level: null });
});

test('a home without investing sees moments only', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, XTB);
  await synced(r);
  expect((await r.patch('/api/layout/features', { data: { investing: false } })).ok()).toBe(true);
  const s = await screen(r);
  expect(s).toMatchObject({ level: null, rules: null });
  expect(await streaks(r)).toEqual([]);
  expect(moments(s).filter((id) => ['firstPurchase', 'investingYears'].includes(id))).toEqual([]);
});

test('a home does not see what another home earned', async ({ browser }) => {
  const [ola, obcy] = [await person(browser, 'Ola'), await person(browser, 'Obcy')];
  await upload(ola.page.request, XTB);
  await screen(ola.page.request);
  const theirs = await screen(obcy.page.request);
  expect(theirs.moments).toEqual([]);
  expect(theirs.level).toBe(1);
});

test('hiding it all is kept for the person alone, and streaks are no longer a choice', async ({
  browser,
}) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  await joinHousehold(jan.page, ola.householdId, 'viewer');
  const r = jan.page.request;
  expect((await r.patch('/api/badges/prefs', { data: { streaks: ['sun'] } })).status()).toBe(400);
  expect(await (await r.patch('/api/badges/prefs', { data: { off: true } })).json()).toEqual({ off: true });
  expect(await screen(r)).toEqual({ off: true });
  expect(await (await r.get('/api/badges/news')).json()).toEqual({ first: false, level: null, items: [] });
  expect((await screen(ola.page.request)).off).toBe(false);
});

test('a person whose access was withdrawn and given back keeps the crest and moments', async ({
  browser,
}) => {
  const [ola, jan] = [await person(browser, 'Ola'), await person(browser, 'Jan')];
  const { email } = await (await jan.page.request.get('/api/auth/me')).json();
  await joinHousehold(jan.page, ola.householdId, 'importer');
  await upload(jan.page.request, XTB);
  await synced(jan.page.request);
  const before = await screen(jan.page.request);
  expect(before.level).toBe(2);
  const members = `/api/household/members/${jan.id}`;
  expect((await ola.page.request.post(`${members}/revoke`)).ok()).toBe(true);
  expect((await jan.page.request.get('/api/badges')).status()).toBe(401);
  await screen(ola.page.request);
  expect((await ola.page.request.post(`${members}/restore`)).ok()).toBe(true);
  expect(
    (await jan.page.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } })).ok(),
  ).toBe(true);
  const after = await screen(jan.page.request);
  expect(after.level).toBeGreaterThanOrEqual(2);
  expect(moments(after)).toEqual(expect.arrayContaining(moments(before)));
});
