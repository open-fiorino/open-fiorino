import { expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, noSidewaysScroll, setLevel, signUp, sql, uploadBank } from './helpers';

const FIRST = '11 1140 2004 0000 3002 0000 8001';
const SECOND = '11 1140 2004 0000 3002 0000 8002';

const upload = async (page: Page, rows: [string, string, string, number, string?][], account: string) =>
  (await (await uploadBank(page.request, mbankFile(rows, account, `${account.slice(-4)}.csv`))).json())
    .accountId as number;
const json = async (page: Page, url: string) => (await page.request.get(`/api/${url}`)).json();
const items = async (page: Page, account: number) =>
  (await json(page, `bank/transactions?account=${account}`)).items;

test('a bank account goes with its transactions and comes back with every link @phone', async ({ page }) => {
  await signUp(page);
  const a = await upload(
    page,
    [
      ['2026-11-10', 'Przelew na oszczędności', '', -500],
      ['2026-11-15', 'SPLATA KREDYTU', '', -2036.36],
      ['2026-11-20', 'Kino', '', -40],
    ],
    FIRST,
  );
  const b = await upload(page, [['2026-11-10', 'Przelew na oszczędności', '', 500]], SECOND);
  const { id: loan } = await (
    await page.request.post('/api/loans', {
      data: {
        name: 'Mieszkanie',
        amount: 300000,
        firstDue: '2024-01-15',
        months: 360,
        rate: 7.2,
        kind: 'equal',
        accountId: a,
      },
    })
  ).json();
  const [kino, rata] = await items(page, a);
  await page.request.patch(`/api/bank/transactions/${kino.id}`, {
    data: { note: 'z Olą', tags: ['wyjście'] },
  });
  expect((await page.request.post(`/api/loans/${loan}/payments`, { data: { txId: rata.id } })).ok()).toBe(
    true,
  );
  const state = async () => ({
    a: await items(page, a),
    b: await items(page, b),
    accounts: await json(page, 'bank/accounts'),
    loan: (await json(page, `loans/${loan}`)).loan,
    payment: (await json(page, `loans/payment/${rata.id}`)).payment,
    report: await json(page, 'reports?year=2026'),
    imports: (await json(page, 'imports')).items,
  });
  const before = await state();
  expect(before.loan.accountId).toBe(a);

  await page.goto('/transactions/accounts');
  const name = before.accounts.find((x: { id: number }) => x.id === a).name;
  await page.getByRole('button', { name, exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Usuń konto' }).click();
  await expect(dialog.getByText('Zniknie: 3 transakcje.')).toBeVisible();
  await expect(dialog.getByText(/Zmienią się budżet, koperty/)).toBeVisible();
  await expect(dialog.getByText(/Raty kredytów płacone z tego konta/)).toBeVisible();
  await noSidewaysScroll(page);
  await dialog.getByRole('button', { name: 'Usuń konto' }).click();
  await expect(page.getByText(/usunięte\. Możesz to cofnąć/)).toBeVisible();

  expect((await json(page, 'bank/accounts')).map((x: { id: number }) => x.id)).toEqual([b]);
  expect((await json(page, `loans/${loan}`)).loan.accountId).toBeNull();
  // Without its other side the transfer is plain income.
  expect((await items(page, b))[0].transfer).toBe(false);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByRole('button', { name, exact: true })).toHaveCount(name === 'x' ? 0 : 1);
  expect(await state()).toEqual(before);
});

test('a brokerage account goes from the portfolio and comes back; the same account added again is refused', async ({
  page,
}) => {
  await signUp(page);
  await page.request.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'IKE Ola', broker: 'other', wrapper: 'ike' },
      items: [
        { type: 'deposit', date: '2026-03-01', amount: 1000 },
        { type: 'buy', date: '2026-03-02', symbol: 'CDR.PL', quantity: 1.23456789, price: 100 },
      ],
    },
  });
  const state = async () => ({
    operations: (await json(page, 'investments/operations')).items,
    accounts: (await json(page, 'investments/portfolio')).accounts,
  });
  // The value changes once the prices have come.
  await expect.poll(async () => (await json(page, 'investments/portfolio')).syncing).toBe(false);
  const before = await state();
  expect(before.operations).toHaveLength(2);
  await page.goto('/investments/accounts');
  await page.getByRole('button', { name: 'Zmień konto IKE Ola' }).click();
  await page.getByRole('dialog', { name: 'Zmień konto' }).getByRole('button', { name: 'Usuń konto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Usunąć IKE Ola?' });
  await expect(dialog.getByText('Zniknie: 2 operacje.')).toBeVisible();
  await expect(dialog.getByText(/wyniki, wykresy, dochód pasywny/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Usuń konto' }).click();
  await expect(page.getByText(/IKE Ola: usunięte/)).toBeVisible();
  expect((await state()).operations).toEqual([]);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByRole('button', { name: 'Zmień konto IKE Ola' })).toBeVisible();
  expect(await state()).toEqual(before);
});

test('an account added again meanwhile keeps the old one from coming back', async ({ page }) => {
  await signUp(page);
  const rows: [string, string, string, number][] = [['2026-11-20', 'Kino', '', -40]];
  const a = await upload(page, rows, FIRST);
  expect((await page.request.delete(`/api/bank/accounts/${a}`)).status()).toBe(204);
  const again = await upload(page, rows, FIRST);
  const refused = await page.request.post(`/api/bank/accounts/${a}/restore`);
  expect(refused.status()).toBe(409);
  expect((await refused.json()).message).toContain('dodane jeszcze raz');
  await page.request.delete(`/api/bank/accounts/${again}`);
  expect((await page.request.post(`/api/bank/accounts/${a}/restore`)).status()).toBe(204);
  expect(await items(page, a)).toHaveLength(1);
});

test('access of the others to a removed account comes back as it was', async ({ page, browser }) => {
  await signUp(page);
  const a = await upload(page, [['2026-11-20', 'Kino', '', -40]], FIRST);
  const { id } = await (
    await page.request.post('/api/loans', {
      data: { name: 'Auto', amount: 9000, firstDue: '2026-01-15', months: 12, rate: 7, kind: 'equal' },
    })
  ).json();
  const other = await browser.newPage();
  await signUp(other);
  const { householdId } = await json(page, 'auth/me');
  const jan = await joinHousehold(other, householdId, 'owner');
  const access = () =>
    sql(
      `SELECT bank_account_id, loan_id, level FROM account_access
       WHERE user_id = $1 AND (bank_account_id = $2 OR loan_id = $3) ORDER BY loan_id`,
      [jan, a, id],
    );
  await setLevel(jan, 'bank', a, 'balance');
  await setLevel(jan, 'loan', id, 'hidden');
  const before = await access();
  expect(before).toHaveLength(2);
  for (const url of [`bank/accounts/${a}`, `loans/${id}`]) {
    expect((await page.request.delete(`/api/${url}`)).status()).toBe(204);
    // Only the one who removed it may bring it back.
    expect((await other.request.post(`/api/${url}/restore`)).status()).toBe(404);
    expect((await page.request.post(`/api/${url}/restore`)).status()).toBe(204);
  }
  expect(await access()).toEqual(before);
  await other.close();
});
