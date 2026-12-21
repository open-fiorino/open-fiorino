import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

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
  await page.getByRole('button', { name: 'Zapisz 10 nowych' }).click();
  await expect(page.locator('main').getByText(/Dodane: 10\soperacji/)).toBeVisible();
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
