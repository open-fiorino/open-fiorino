import { type APIRequestContext, expect, test } from '@playwright/test';
import { mbankFile, signUp, sql, uploadBank } from './helpers';
import { ownServer } from './own-server';

const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-09', 'JMP S.A. BIEDRONKA 1234', '', -50],
  ['2026-12-08', 'UBER *EATS', '', -40],
  ['2026-12-07', 'PayU S.A. zamowienie 123', '', -30],
  ['2026-12-06', 'WYNAGRODZENIE NIANI', '', -500],
  ['2026-12-05', 'WYNAGRODZENIE', 'Firma Przykład', 5000],
  ['2026-12-04', 'NETFLIX.COM', '', -43],
];
const EXPECTED = {
  'JMP S.A. BIEDRONKA 1234': ['Jedzenie', 'company'],
  'UBER *EATS': ['Na mieście', 'company'],
  'PayU S.A. zamowienie 123': [null, null],
  'WYNAGRODZENIE NIANI': [null, null],
  WYNAGRODZENIE: ['Wynagrodzenie', 'company'],
  'NETFLIX.COM': ['Stałe opłaty', 'company'],
};
interface Tx {
  id: number;
  description: string;
  category: string | null;
  categoryId: number;
  categoryBy: string | null;
}
const transactions = async (r: APIRequestContext): Promise<Tx[]> =>
  (await (await r.get('/api/bank/transactions')).json()).items;
const categories = async (r: APIRequestContext) =>
  Object.fromEntries((await transactions(r)).map((t) => [t.description, [t.category, t.categoryBy]]));

test('companies get categories at import, the same as the preview shows, and the transaction says why @phone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const file = mbankFile(ROWS);
  const preview = await (await r.post('/api/bank/preview', { multipart: { file } })).json();
  await uploadBank(r, file);
  expect(await categories(r)).toEqual(EXPECTED);
  expect(
    Object.fromEntries(
      preview.rows.map((x: { description: string; category: string | null }) => [x.description, x.category]),
    ),
  ).toEqual(Object.fromEntries(Object.entries(EXPECTED).map(([k, v]) => [k, v[0]])));

  await page.goto('/transactions');
  await page.getByRole('button', { name: /^Szczegóły: NETFLIX/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Kategoria')).toHaveAccessibleDescription('Rozpoznana po nazwie firmy');
  await dialog.getByLabel('Kategoria').selectOption({ label: 'Rozrywka i podróże' });
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: /^Szczegóły: NETFLIX/ }).click();
  await expect(dialog.getByLabel('Kategoria')).toHaveAccessibleDescription('Wybrana ręcznie');
});

test('a rule and a choice of the home win, a renamed category still gets its companies, other homes see nothing', async ({
  browser,
}) => {
  const [a, b] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
  await signUp(a);
  await signUp(b);
  await uploadBank(a.request, mbankFile(ROWS));
  const all = await transactions(a.request);
  const id = (name: string) => all.find((t) => t.description.includes(name))!;
  const fun = (await (await a.request.get('/api/bank/categories')).json()).find(
    (c: { name: string }) => c.name === 'Rozrywka i podróże',
  ).id;
  // A rule for one shop, a choice by hand for another, and a new name of a starting category.
  await a.request.patch(`/api/bank/transactions/${id('BIEDRONKA').id}`, {
    data: { categoryId: fun, rule: 'biedronka' },
  });
  await a.request.patch(`/api/bank/transactions/${id('EATS').id}`, { data: { categoryId: fun } });
  await sql(`UPDATE categories SET name = 'Abonamenty' WHERE id = $1`, [id('NETFLIX').categoryId]);
  await uploadBank(
    a.request,
    mbankFile([
      ['2026-12-20', 'BIEDRONKA 77', '', -9],
      ['2026-12-19', 'SPOTIFY AB', '', -20],
    ]),
  );
  expect(await categories(a.request)).toMatchObject({
    'BIEDRONKA 77': ['Rozrywka i podróże', 'rule'],
    'SPOTIFY AB': ['Abonamenty', 'company'],
    'UBER *EATS': ['Rozrywka i podróże', 'user'],
  });
  // Taking the rule back returns its shops to the list; the choice by hand stays.
  const [rule] = await (await a.request.get('/api/bank/rules')).json();
  expect((await a.request.delete(`/api/bank/rules/${rule.id}`)).ok()).toBe(true);
  expect(await categories(a.request)).toMatchObject({
    'BIEDRONKA 77': ['Jedzenie', 'company'],
    'UBER *EATS': ['Rozrywka i podróże', 'user'],
  });

  await uploadBank(b.request, mbankFile(ROWS));
  expect(await categories(b.request)).toEqual(EXPECTED);
});

test('after an update older transactions without a category get one, others stay', async ({ playwright }) => {
  const server = await ownServer('companies');
  try {
    const r = await playwright.request.newContext({ baseURL: server.baseURL });
    const email = 'ola@example.com';
    expect(
      (await r.post('/api/auth/register', { data: { email, password: 'correct-horse', name: 'Ola' } })).ok(),
    ).toBe(true);
    await uploadBank(r, mbankFile(ROWS));
    // As it was before the update: no list, one category from a copied rule, one by hand.
    const other = `(SELECT id FROM categories WHERE key = 'health')`;
    await server.sql(`UPDATE bank_tx SET category_id = NULL, category_by = NULL`);
    await server.sql(
      `UPDATE bank_tx SET category_id = ${other}, category_by = 'rule' WHERE description LIKE 'NETFLIX%'`,
    );
    await server.sql(
      `UPDATE bank_tx SET category_id = ${other}, category_by = 'user' WHERE description LIKE 'UBER%'`,
    );
    await server.sql(`UPDATE households SET companies_seen = NULL`);
    await server.restart();
    await expect
      .poll(() => categories(r))
      .toEqual({ ...EXPECTED, 'NETFLIX.COM': ['Zdrowie', 'company'], 'UBER *EATS': ['Zdrowie', 'user'] });
  } finally {
    await server.stop();
  }
});
