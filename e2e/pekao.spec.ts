import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, noSidewaysScroll, signUp, sql } from './helpers';

const FILE = (kind: 'account' | 'loan') => `integrations/pekao/examples/${kind}.csv`;
const LOAN = {
  name: 'Dom',
  amount: 205000,
  firstDue: '2026-02-10',
  months: 120,
  rate: 6,
  kind: 'equal',
  grace: 6,
  dayCount: '30/360',
  workingDays: true,
};
const json = async (page: Page, url: string) => (await page.request.get(`/api/${url}`)).json();

async function openPekao(page: Page) {
  await page.goto('/import');
  await page.getByRole('button', { name: /^Pekao konto, kredyt/ }).click();
}
async function dropAccount(page: Page) {
  await openPekao(page);
  await page
    .getByRole('region', { name: 'Historia rachunku' })
    .locator('input[type=file]')
    .setInputFiles(FILE('account'));
  await page.getByRole('button', { name: 'Zapisz 11 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.locator('main').getByText(/Dodane: 11\soperacji/)).toBeVisible();
}
async function dropLoan(page: Page) {
  await openPekao(page);
  await page
    .getByRole('region', { name: 'Historia kredytu' })
    .locator('input[type=file]')
    .setInputFiles(FILE('loan'));
  await expect(page.locator('main').getByText(/2\swypłaty i 7\srat/)).toBeVisible();
}

for (const order of ['account first', 'loan first'] as const) {
  test(`both files of Pekao link installments with transactions, ${order} @phone`, async ({ page }) => {
    await signUp(page);
    const { id } = await (await page.request.post('/api/loans', { data: LOAN })).json();
    const loan = async () => {
      await dropLoan(page);
      await page.getByLabel('Do którego kredytu?').selectOption({ label: 'Dom' });
      await noSidewaysScroll(page);
      await page.getByRole('button', { name: 'Dodaj do kredytu' }).click();
      await expect(page.getByText('Raty dodane do kredytu Dom.')).toBeVisible();
    };
    if (order === 'loan first') await loan();
    await dropAccount(page);
    if (order === 'account first') await loan();

    const d = await json(page, `loans/${id}`);
    const [account] = await json(page, 'bank/accounts');
    expect(d.loan.accountId).toBe(account.id);
    expect(d.links).toEqual({ linked: 4, open: [] });
    const { items } = await json(page, 'bank/transactions?q=kredytu');
    expect(items).toHaveLength(4);
    const last = items.find((t: { amount: number }) => t.amount === -2363.54);
    expect((await json(page, `loans/payment/${last.id}`)).payment).toMatchObject({
      loanId: id,
      principal: 1338.54,
      interest: 1025,
    });
  });
}

test('the history of a loan starts a new loan, and each file is refused where nothing fits', async ({
  page,
}) => {
  await signUp(page);
  await dropLoan(page);
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page).toHaveURL(/\/loans\/new$/);
  await expect(page.getByLabel('Data pierwszej raty')).toHaveValue('2026-02-10');
  await expect(page.getByLabel('Kwota kredytu')).toHaveValue('205000');
  await expect(page.getByRole('group', { name: 'Wypłata 2' })).toBeVisible();
  await page.getByLabel('Nazwa').fill('Dom');
  await page.getByLabel('Ostatnia rata').fill('2036-01-10');
  await page.getByLabel('Oprocentowanie', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  await expect(page.getByRole('heading', { name: 'Dom', exact: true })).toBeVisible();
  const [{ id }] = await json(page, 'loans');
  expect((await json(page, `loans/${id}`)).history).toHaveLength(7);

  // A second upload of the account adds nothing.
  await dropAccount(page);
  await openPekao(page);
  await page
    .getByRole('region', { name: 'Historia rachunku' })
    .locator('input[type=file]')
    .setInputFiles(FILE('account'));
  await expect(page.getByRole('button', { name: /już/ })).toBeDisabled();
  const wrong = await page.request.post('/api/bank/import', {
    multipart: {
      file: {
        name: 'loan.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'Data księgowania;Typ operacji;Wartość;Kapitał do spłaty\n10.02.2026;SPŁATA RATY;1,00 PLN;5,00\n',
        ),
      },
    },
  });
  expect(wrong.status()).toBe(400);
});

const MIGRATION = 'apps/api/migrations/202612271400_pekao_card_shop.sql';
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** The key an earlier version saved a row under, as `fingerprint` of the API makes it. */
const earlierKey = (date: string, amount: number, description: string, shop: string) =>
  createHash('sha1')
    .update([date, amount.toFixed(2), plain(description), plain(shop)].join('|'))
    .digest('hex');

test('card payments saved under the card number get the shop, keep what was added and come back never', async ({
  page,
}) => {
  await signUp(page);
  const extra =
    "06.07.2026;06.07.2026;SKLEP PRZYKŁAD;;'11124000000000000000000001;;*********0000;-23,00;PLN;'C000000000000016;TRANSAKCJA KARTĄ PŁATNICZĄ";
  const [head, ...rest] = readFileSync(FILE('account'), 'utf8').trimEnd().split('\n');
  const file = {
    name: 'account.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([head, extra, ...rest].join('\n')),
  };
  const imported = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
  expect(imported.rowsNew).toBe(12);

  // The rows as an earlier version saved them: the kind or the cover as the title, and the key made from it.
  const cards = await sql<{ id: number; date: string; amount: string; counterparty: string }>(
    `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, amount, counterparty FROM bank_tx
     WHERE account_id = $1 AND description = '' ORDER BY counterparty`,
    [imported.accountId],
  );
  expect(cards.map((c) => c.counterparty)).toEqual([
    'KAWIARNIA PRZYKŁAD WARSZAWA',
    'PIEKARNIA PRZYKŁAD',
    'SKLEP PRZYKŁAD',
  ]);
  const [cafe, bakery, shop] = cards;
  const earlier = {
    [cafe.id]: 'TRANSAKCJA KARTĄ PŁATNICZĄ',
    [bakery.id]: '*********0000',
    [shop.id]: '*********0000',
  };
  for (const c of cards)
    await sql('UPDATE bank_tx SET description = $2, fingerprint = $3 WHERE id = $1', [
      c.id,
      earlier[c.id],
      earlierKey(c.date, Number(c.amount), earlier[c.id], c.counterparty),
    ]);
  expect((await page.request.delete(`/api/bank/transactions/${shop.id}`)).ok()).toBe(true);
  const [category] = await sql<{ id: number }>(
    `SELECT c.id FROM categories c JOIN bank_accounts a ON a.household_id = c.household_id WHERE a.id = $1 LIMIT 1`,
    [imported.accountId],
  );
  const [admin] = await sql<{ id: number }>('SELECT id FROM users WHERE email = $1', [ADMIN.email]);
  await sql(
    `UPDATE bank_tx SET category_id = $2, category_by = 'user', note = 'na spotkanie', tags = '{praca}' WHERE id = $1`,
    [cafe.id, category.id],
  );
  await sql('INSERT INTO bank_tx_splits (tx_id, category_id, amount) VALUES ($1, $2, -8.5), ($1, $2, -10)', [
    cafe.id,
    category.id,
  ]);
  await sql(
    'INSERT INTO tx_hidden (tx_id, user_id, hidden_by) SELECT $1, $2, user_id FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id WHERE t.id = $1',
    [cafe.id, admin.id],
  );

  await sql(`BEGIN; ${readFileSync(MIGRATION, 'utf8')} COMMIT;`);

  const after = await sql<{
    id: number;
    description: string;
    note: string;
    tags: string[];
    category_id: number;
  }>(
    'SELECT id, description, note, tags, category_id FROM bank_tx WHERE id = ANY($1::bigint[]) ORDER BY counterparty',
    [[cafe.id, bakery.id]],
  );
  expect(after).toEqual([
    { id: cafe.id, description: '', note: 'na spotkanie', tags: ['praca'], category_id: category.id },
    expect.objectContaining({ id: bakery.id, description: '' }),
  ]);
  expect(await sql('SELECT 1 FROM bank_tx_splits WHERE tx_id = $1', [cafe.id])).toHaveLength(2);
  expect(await sql('SELECT 1 FROM tx_hidden WHERE tx_id = $1', [cafe.id])).toHaveLength(1);

  // The same file again adds nothing: not the saved payments, not the removed one.
  const again = await page.request.post('/api/bank/preview', { multipart: { file } });
  expect(await again.json()).toMatchObject({ count: 12, duplicates: 12 });
  const second = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
  expect(second).toMatchObject({ rowsNew: 0, rowsDup: 12 });

  await page.goto('/transactions?q=piekarnia');
  await expect(page.locator('main').getByText('PIEKARNIA PRZYKŁAD').first()).toBeVisible();
  await expect(page.locator('main').getByText('*********0000')).toHaveCount(0);
});
