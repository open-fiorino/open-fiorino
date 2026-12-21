import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, signUp, uploadBank } from './helpers';

interface Tx {
  id: number;
  date: string;
  category: string | null;
  categoryBy: string | null;
}
const at = async (r: APIRequestContext, date: string): Promise<Tx> =>
  (await (await r.get(`/api/bank/transactions?from=${date}&to=${date}`)).json()).items[0];
const categoryOf = async (r: APIRequestContext, name: string): Promise<number> =>
  (await (await r.get('/api/bank/categories')).json()).find((c: { name: string }) => c.name === name).id;
const choose = async (r: APIRequestContext, date: string, name: string, more: object = {}) => {
  const answer = await r.patch(`/api/bank/transactions/${(await at(r, date)).id}`, {
    data: { categoryId: await categoryOf(r, name), ...more },
  });
  expect(answer.ok()).toBe(true);
};
/** One purchase in a file of its own: the preview must say what the import then saves. */
async function buy(r: APIRequestContext, date: string, shop: string, account?: string) {
  const file = mbankFile([[date, shop, '', -10]], account, `${date}.csv`);
  const seen = await (await r.post('/api/bank/preview', { multipart: { file } })).json();
  expect((await uploadBank(r, file)).ok()).toBe(true);
  const saved = await at(r, date);
  expect(seen.rows[0].category).toBe(saved.category);
  return [saved.category, saved.categoryBy];
}
const person = async (browser: import('@playwright/test').Browser): Promise<Page> => {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  return page;
};

test('one choice by hand teaches the next purchase of the shop, two different ones must agree', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  expect(await buy(r, '2026-10-01', 'PRACOWNIA ROZA 1')).toEqual([null, null]);
  expect(await buy(r, '2026-10-02', 'PRACOWNIA ROZA 2')).toEqual([null, null]);
  await choose(r, '2026-10-02', 'Zakupy');
  expect(await buy(r, '2026-10-03', 'PRACOWNIA ROZA 3')).toEqual(['Zakupy', 'learned']);
  // The older one stays as it was, and another shop learns nothing from the first word alone.
  expect((await at(r, '2026-10-01')).category).toBeNull();
  expect(await buy(r, '2026-10-04', 'PRACOWNIA LALEK')).toEqual([null, null]);

  await choose(r, '2026-10-03', 'Dzieci i zwierzęta');
  expect(await buy(r, '2026-10-05', 'PRACOWNIA ROZA 5')).toEqual([null, null]);
  await choose(r, '2026-10-05', 'Dzieci i zwierzęta');
  expect(await buy(r, '2026-10-06', 'PRACOWNIA ROZA 6')).toEqual(['Dzieci i zwierzęta', 'learned']);

  await page.goto('/transactions');
  await page.getByRole('button', { name: /^Szczegóły: PRACOWNIA ROZA 6/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Kategoria')).toHaveAccessibleDescription(
    'Tak jak ostatnio dla tego sklepu',
  );
});

test('a habit beats the list of companies, a rule beats a habit', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  expect(await buy(r, '2026-10-01', 'LIDL 1')).toEqual(['Jedzenie', 'company']);
  await choose(r, '2026-10-01', 'Zdrowie');
  expect(await buy(r, '2026-10-02', 'LIDL 2')).toEqual(['Zdrowie', 'learned']);
  await choose(r, '2026-10-01', 'Transport', { rule: 'lidl' });
  expect(await buy(r, '2026-10-03', 'LIDL 3')).toEqual(['Transport', 'rule']);
});

test('a purchase hidden from somebody who sees the account teaches nothing, nor does another home', async ({
  browser,
}) => {
  const [ola, jan, other] = [await person(browser), await person(browser), await person(browser)];
  const me = await (await ola.request.get('/api/auth/me')).json();
  const janId = await joinHousehold(jan, me.householdId, 'owner');
  const r = ola.request;
  await buy(r, '2026-10-01', 'PRACOWNIA ROZA 1');
  await choose(r, '2026-10-01', 'Zakupy');
  const secret = await at(r, '2026-10-01');
  const hide = (hiddenFrom: number[]) =>
    r.put(`/api/bank/transactions/${secret.id}/privacy`, { data: { hiddenFrom, until: null } });
  expect((await hide([janId])).ok()).toBe(true);
  expect(await buy(r, '2026-10-02', 'PRACOWNIA ROZA 2')).toEqual([null, null]);
  // An account that does not exist yet will be seen by Jan too.
  expect(await buy(r, '2026-10-03', 'PRACOWNIA ROZA 3', '33 1140 2004 0000 3002 0000 0003')).toEqual([
    null,
    null,
  ]);
  expect((await hide([])).ok()).toBe(true);
  expect(await buy(r, '2026-10-04', 'PRACOWNIA ROZA 4')).toEqual(['Zakupy', 'learned']);
  expect(await buy(other.request, '2026-10-05', 'PRACOWNIA ROZA 5')).toEqual([null, null]);
});
