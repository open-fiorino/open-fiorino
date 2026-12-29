import { expect, type Page } from '@playwright/test';
import { joinHousehold, noSidewaysScroll, setLevel, signUp } from './helpers';
import { reliefAccount } from './relief.helpers';
import { onDay } from './on-day';

/** Limits and dates of the year are checked for 2026 (apps/api/src/tax). */
const test = onDay('2026-12-20');

const relief = async (page: Page, year = 2026) => (await page.request.get(`/api/tax/relief/${year}`)).json();
const plain = (s: string) => s.replace(/\s/g, ' ');

test('IKE and IKZE limits with a planned deposit and the dates of the year @phone', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await reliefAccount(page.request, 'ike', [
    { type: 'deposit', date: '2026-01-10', amount: 20_000 },
    { type: 'deposit', date: '2026-06-10', amount: 4_000 },
    { type: 'deposit', date: '2025-06-10', amount: 9_999 },
  ]);
  await reliefAccount(page.request, 'ikze', [{ type: 'deposit', date: '2026-03-02', amount: 2_000 }]);

  await page.goto('/limits');
  await expect(page.getByRole('heading', { name: 'Terminy wpłat 2026' })).toBeVisible();
  await expect(page.getByTestId('term').first()).toContainText('Ostatni dzień wpłat na IKE i IKZE');

  const ike = page.locator('app-limit-card[kind="ike"]');
  await expect(ike.getByRole('heading', { name: 'IKE 2026' })).toBeVisible();
  await expect(ike).toContainText(/24\s000,00\s*zł/);
  await expect(ike).toContainText(/wpłacone z 28\s260,00\s*zł/);
  await expect(ike.getByTestId('limit-status')).toHaveText(/Zostało 4\s260\s*zł limitu/);

  const ikze = page.locator('app-limit-card[kind="ikze"]');
  await expect(ikze).toContainText(/obniży podatek o 240,00\s*zł/);
  await expect(ikze).toContainText(/pełna wpłata o 1\s356,48\s*zł/);
  await ikze.getByRole('button', { name: 'Podatek i firma' }).click();
  const dialog = page.getByRole('dialog', { name: 'Podatek i firma' });
  await dialog.getByLabel('Stawka podatku').selectOption({ label: '32% (drugi próg)' });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(ikze).toContainText(/wpłacone z 16\s956,00\s*zł/);
  await expect(ikze).toContainText(/obniży podatek o 640,00\s*zł/);
  await noSidewaysScroll(page);

  await page.getByRole('group', { name: 'Rok wpłat' }).getByRole('button', { name: '2025' }).click();
  await expect(ike).toContainText(/9\s999,00\s*zł/);
  await expect(ike).toContainText(/wpłacone z 26\s019,00\s*zł/);

  // One screen with the accounts on top; the dates of the return are with the taxes.
  await expect(page).toHaveURL(/\/investments\/accounts\?limits=2025$/);
  await expect(page.getByRole('region', { name: 'IKE', exact: true })).toContainText('Konto IKE');
  await expect(page.getByTestId('term').filter({ hasText: 'PIT-8C' })).toHaveCount(0);
  await page.goto('/tax');
  const terms = page.getByTestId('term');
  await expect(terms).toHaveCount(2);
  await expect(terms.first()).toContainText('PIT-8C');
  await expect(terms.last().getByRole('button', { name: /^Dodaj do kalendarza/ })).toBeVisible();
  await noSidewaysScroll(page);

  await page.request.patch('/api/layout/features', { data: { tax: false } });
  await page.goto('/investments/accounts');
  await expect(page.getByRole('region', { name: 'IKE', exact: true })).toBeVisible();
  await expect(page.locator('app-limits')).toHaveCount(0);
});

test('the relief follows the form of taxation, a tax card has none @phone', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await reliefAccount(page.request, 'ikze', [{ type: 'deposit', date: '2026-03-02', amount: 2_000 }]);
  await page.goto('/limits');
  const ikze = page.locator('app-limit-card[kind="ikze"]');
  const dialog = page.getByRole('dialog', { name: 'Podatek i firma' });
  await ikze.getByRole('button', { name: 'Podatek i firma' }).click();
  const form = dialog.getByLabel('Forma opodatkowania');
  await form.selectOption({ label: 'Ryczałt od przychodów' });
  await dialog.getByLabel('Stawka podatku').selectOption({ label: '8,5% (usługi, najem)' });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(ikze).toContainText(/obniży podatek o 170,00\s*zł/);
  await expect(ikze).toContainText(/wpłacone z 16\s956,00\s*zł/);
  await expect(ikze).toContainText('8,5%');
  await noSidewaysScroll(page);

  await ikze.getByRole('button', { name: 'Podatek i firma' }).click();
  await form.selectOption({ label: 'Karta podatkowa' });
  await expect(dialog.getByLabel('Stawka podatku')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(ikze.getByText('Karta podatkowa nie daje ulgi na IKZE').first()).toBeVisible();
  await expect(ikze).not.toContainText('obniży podatek');

  const wrong = { form: 'linear', rate: 12, business: true };
  expect((await page.request.put('/api/tax/relief/2026/settings', { data: wrong })).status()).toBe(400);
});

test('kinds of accounts a person does not have take one line and lead to adding one @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.goto('/limits');
  await expect(page).toHaveURL(/\/investments\/accounts$/);
  const missing = page.getByTestId('missing');
  await expect(page.getByText('Nie masz jeszcze: IKE, IKZE, OKI')).toBeVisible();
  await expect(page.locator('app-limit-card')).toHaveCount(0);
  await missing.getByText('Nie masz jeszcze: IKE, IKZE, OKI').click();
  await expect(missing).toContainText(/Założysz go od 1\s/);
  await expect(missing.getByRole('link', { name: 'Dodaj OKI' })).toHaveCount(0);
  await missing.getByRole('link', { name: 'Dodaj IKE' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dodaj konto' });
  await expect(dialog.getByLabel('Rodzaj konta')).toHaveValue('ike');
  await expect(dialog.getByLabel('Nazwa konta')).toHaveValue('IKE');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/investments\/accounts$/);
});

test('every year from 2020 has its limit and a source', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  const limits: Record<number, [number, number]> = {
    2020: [15_681, 6_272.4],
    2021: [15_777, 6_310.8],
    2022: [17_766, 7_106.4],
    2023: [20_805, 8_322],
    2024: [23_472, 9_388.8],
    2025: [26_019, 10_407.6],
    2026: [28_260, 11_304],
  };
  for (const [year, [ike, ikze]] of Object.entries(limits)) {
    const r = await relief(page, Number(year));
    expect(r.limits.ike).toBe(ike);
    expect(r.limits.ikze).toBe(ikze);
    const urls = r.sources.filter((s: { rule: string }) => s.rule.includes(year));
    expect(urls.length).toBe(2);
    for (const s of urls) expect(s.url).toMatch(/^https:\/\/(www\.gov\.pl|api\.sejm\.gov\.pl)\//);
  }
  expect((await page.request.get('/api/tax/relief/2019')).status()).toBe(404);

  await page.goto('/limits?limits=2020');
  await page.getByText('Skąd limity i zasady').click();
  await expect(page.getByRole('link', { name: 'Źródło' }).first()).toHaveAttribute('href', /gov\.pl/);
  await expect(page.getByText(/Limit wpłat na IKE w 2020: 15\s681 zł/)).toBeVisible();
});

test('going over the limit is said in words and in red; typed-in deposits replace counted ones', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  const id = await reliefAccount(page.request, 'ike', [
    { type: 'deposit', date: '2026-02-01', amount: 30_000 },
  ]);
  await page.goto('/limits');
  const ike = page.locator('app-limit-card[kind="ike"]');
  await expect(ike.getByText('Limit przekroczony', { exact: true })).toBeVisible();
  const status = ike.getByTestId('limit-status');
  await expect(status).toHaveText(/Uwaga: limit przekroczony o 1\s740\s*zł/);
  await expect(status).toHaveCSS('color', 'rgb(186, 29, 39)');

  await ike.getByRole('button', { name: 'Popraw wpłaty' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Wpłacone w 2026').fill('20000');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(status).toHaveText(/Zostało 8\s260\s*zł limitu/);
  await expect(ike).toContainText(/wpisane ręcznie, z operacji 30\s000,00\s*zł/);

  expect((await relief(page)).people[0].ike.accounts[0]).toMatchObject({
    id,
    counted: 30_000,
    stated: 20_000,
  });
  await ike.getByRole('button', { name: 'Popraw wpłaty' }).click();
  await dialog.getByRole('button', { name: 'Licz z operacji' }).click();
  await expect(status).toHaveText(/przekroczony/);
});

test('PPK shows deposits by payer', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  const id = await reliefAccount(page.request, 'ppk', [
    { type: 'deposit', date: '2025-04-15', amount: 250, comment: 'Dopłata powitalna' },
    { type: 'deposit', date: '2026-01-10', amount: 100, payer: 'self' },
    { type: 'deposit', date: '2026-01-10', amount: 75, payer: 'employer' },
    { type: 'deposit', date: '2026-02-10', amount: 100, comment: 'Wpłata pracodawcy' },
    { type: 'value', date: '2026-12-01', amount: 600 },
  ]);
  const ppk = (await relief(page)).people[0].ppk[0];
  expect(ppk).toMatchObject({
    id,
    value: 600,
    year: { self: 100, employer: 175, state: 0 },
    total: { self: 100, employer: 175, state: 250 },
  });

  await page.goto('/limits');
  const card = page.getByTestId(`ppk-${id}`);
  await expect(card.getByRole('row', { name: /Pracodawca/ })).toContainText(/175,00\s*zł/);
  await expect(card.getByRole('row', { name: /Państwo/ })).toContainText(/250,00\s*zł/);
});

test('OKI starts in 2027: a date in 2026, a threshold from 2027', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  const r2026 = await relief(page);
  expect(r2026.terms.map((t: { text: string }) => t.text)).toContain('Rusza Osobiste Konto Inwestycyjne');
  const id = await reliefAccount(page.request, 'oki', [
    { type: 'value', date: '2026-12-01', amount: 120_000 },
  ]);
  const r = await relief(page, 2027);
  expect(r.oki).toMatchObject({ investments: 100_000, savings: 25_000, rate: 0.0085 });
  expect(r.people[0].oki[0]).toMatchObject({ id, value: 120_000, above: 20_000 });
  await page.goto('/tax?limits=2027');
  await expect(page.getByTestId(`oki-${id}`)).toContainText(/Ponad próg o 20\s000,00\s*zł/);
});

test('deposits of another person follow the access to their account', async ({ browser }) => {
  const ola = await browser.newPage();
  await signUp(ola);
  await ola.request.patch('/api/auth/me', { data: { name: 'Ola' } });
  const olaIke = await reliefAccount(ola.request, 'ike', [
    { type: 'deposit', date: '2026-01-10', amount: 1_000 },
  ]);
  const me = await (await ola.request.get('/api/auth/me')).json();

  const jan = await browser.newPage();
  await signUp(jan);
  await jan.request.patch('/api/layout/features', { data: { tax: true } });
  const janId = await joinHousehold(jan, me.householdId, 'importer');

  const people = async () => (await relief(jan)).people as { name: string; ike: { paid: number } | null }[];
  const olaSeen = async () => (await people()).find((p) => p.name === 'Ola');
  expect((await olaSeen())?.ike?.paid).toBe(1_000);

  await setLevel(janId, 'broker', olaIke, 'balance');
  expect(await olaSeen()).toBeUndefined();
  await setLevel(janId, 'broker', olaIke, 'hidden');
  expect(await olaSeen()).toBeUndefined();
  expect(
    (await jan.request.put(`/api/tax/relief/2026/accounts/${olaIke}`, { data: { amount: 5 } })).status(),
  ).toBe(403);

  await setLevel(janId, 'broker', olaIke, 'full');
  await jan.goto('/limits');
  await expect(jan.getByRole('region', { name: 'Konta z ulgą: Ola' })).toContainText(/1\s000,00\s*zł/);
  expect(
    (await jan.request.put(`/api/tax/relief/2026/accounts/${olaIke}`, { data: { amount: 5 } })).status(),
  ).toBe(403);
  expect(plain(await jan.getByRole('region', { name: 'Konta z ulgą: Ola' }).innerText())).not.toContain(
    'Popraw wpłaty',
  );
  await ola.close();
  await jan.close();
});
