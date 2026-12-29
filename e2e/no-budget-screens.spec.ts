import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, uploadBank } from './helpers';

const local = (d: Date) => d.toLocaleDateString('sv-SE');
const today = local(new Date());
const month = today.slice(0, 7);
const WORDS = /kategor|koper[tc]/i;

const method = async (r: APIRequestContext, budget: 'none' | 'envelopes') => {
  const res = await r.put('/api/savings', { data: { budget } });
  expect(res.ok(), await res.text()).toBe(true);
};
const find = async (r: APIRequestContext, q: string) =>
  (await (await r.get(`/api/bank/transactions?q=${encodeURIComponent(q)}`)).json()).items as {
    id: number;
    date: string;
    categoryId: number | null;
    categoryBy: string | null;
  }[];
/** What a person reads on the page, closed details too. */
const visible = (page: Page) => page.locator('main').innerText();

test('a statement imported without a budget is categorised by the rules when the budget comes back', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const first = await uploadBank(
    r,
    mbankFile([[`${month}-01`, 'KWIACIARNIA POD LIPA', '', -60]], undefined, 'pierwszy.csv'),
  );
  expect(first.ok(), await first.text()).toBe(true);
  const categories: { id: number; name: string }[] = await (await r.get('/api/bank/categories')).json();
  const chosen = categories[0]!;
  const [flowers] = await find(r, 'kwiaciarnia');
  const rule = await r.patch(`/api/bank/transactions/${flowers!.id}`, {
    data: { categoryId: chosen.id, rule: 'kwiaciarnia pod lipa' },
  });
  expect(rule.ok(), await rule.text()).toBe(true);

  await method(r, 'none');
  const second = await uploadBank(
    r,
    mbankFile([
      [`${month}-03`, 'KWIACIARNIA POD LIPA', '', -45],
      [`${month}-02`, 'KWIACIARNIA POD LIPA', '', -30],
    ]),
  );
  expect(second.ok(), await second.text()).toBe(true);

  await method(r, 'envelopes');
  const all = await find(r, 'kwiaciarnia');
  expect(all).toHaveLength(3);
  for (const t of all) expect(t.categoryId, t.date).toBe(chosen.id);
  expect(all.filter((t) => t.date !== `${month}-01`).map((t) => t.categoryBy)).toEqual(['rule', 'rule']);
});

test('reports without a budget have no categories and no 50/30/20, and spending is one sum', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await uploadBank(
    r,
    mbankFile([
      [`${month}-02`, 'BIEDRONKA 1234', '', -120],
      [`${month}-01`, 'Wynagrodzenie', 'Firma Przykład', 3000],
    ]),
  );
  await r.put('/api/savings', { data: { budget: '503020' } });
  await method(r, 'none');

  await page.goto('/reports?view=categories');
  const tabs = page.getByRole('group', { name: 'Zakładka raportu' });
  await expect(tabs.getByRole('button', { name: 'Majątek' })).toBeVisible();
  await expect(tabs.getByRole('button', { name: 'Kategorie' })).toHaveCount(0);
  expect(await visible(page)).not.toMatch(WORDS);

  await tabs.getByRole('button', { name: 'Wpływy i wydatki' }).click();
  await expect(page).toHaveURL(/view=flow/);
  await expect(page.getByText(/^50\/30\/20/)).toHaveCount(0);
  await expect(page.locator('ui-legend').getByText('Wydatki', { exact: true })).toBeVisible();
  expect(await visible(page)).not.toMatch(WORDS);

  await method(r, 'envelopes');
  await page.goto('/reports?view=categories');
  await expect(tabs.getByRole('button', { name: 'Kategorie' })).toBeVisible();
});

test('transactions, an account and the window of a transaction show no category without a budget', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const imp = await (
    await uploadBank(
      r,
      mbankFile([
        [`${month}-02`, 'BIEDRONKA 1234', '', -120],
        [`${month}-01`, 'Wynagrodzenie', 'Firma Przykład', 3000],
      ]),
    )
  ).json();
  const [shop] = await find(r, 'biedronka');
  const before = shop!.categoryId;
  expect(before).not.toBeNull();
  await method(r, 'none');

  await page.goto('/transactions');
  await expect(page.getByRole('button', { name: /BIEDRONKA 1234/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Filtry/ }).click();
  await expect(page.getByLabel('Od', { exact: true })).toBeVisible();
  expect(await visible(page)).not.toMatch(WORDS);

  await page
    .getByRole('button', { name: /BIEDRONKA 1234/ })
    .first()
    .click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByLabel('Przelew między kontami')).toBeVisible();
  expect(await panel.innerText()).not.toMatch(WORDS);
  await panel.getByLabel('Notatka').fill('Zakupy na weekend');
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel).toBeHidden();
  const [saved] = await find(r, 'biedronka');
  expect(saved!.categoryId).toBe(before);

  await page.goto(`/accounts/${imp.accountId}`);
  await expect(page.getByRole('button', { name: /BIEDRONKA 1234/ }).first()).toBeVisible();
  expect(await visible(page)).not.toMatch(WORDS);

  await method(r, 'envelopes');
  await page.goto('/transactions');
  await expect(page.getByRole('columnheader', { name: 'Kategoria lub konto' })).toBeVisible();
});
