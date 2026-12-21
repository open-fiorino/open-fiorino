import { expect, type Page, test } from '@playwright/test';
import {
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  setLevel,
  signUp,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';

const local = (d: Date) => d.toLocaleDateString('sv-SE');
const today = local(new Date());
const thisYear = Number(today.slice(0, 4));
const last = thisYear - 1;
const pad = (n: number) => String(n).padStart(2, '0');
const cents = (x: number) => Math.round(x * 100);

/** A year and a bit of an invented statement: salary, shopping, fuel and restaurants every month. */
function statement() {
  const rows: [string, string, string, number][] = [
    [`${last - 1}-12-10`, 'Wynagrodzenie', 'Firma Przykład', 9000],
  ];
  for (const year of [last, thisYear]) {
    for (let m = 1; m <= 12; m++) {
      const at = (d: number) => `${year}-${pad(m)}-${pad(d)}`;
      rows.push(
        [at(10), 'Wynagrodzenie', 'Firma Przykład', 10000 + (m === 4 ? 3000 : 0)],
        [at(12), 'BIEDRONKA 1234', '', -(2000 + m * 50)],
        [at(15), 'ORLEN STACJA 12', '', -400],
        [at(20), 'Restauracja Przykład', '', -(200 + (year - last) * 60 + m * 10)],
      );
    }
  }
  return mbankFile(rows.filter(([d]) => d <= today).reverse());
}

async function seed(page: Page) {
  await signUp(page);
  const imp = await (await uploadBank(page.request, statement())).json();
  await page.request.patch(`/api/bank/accounts/${imp.accountId}`, {
    data: { balance: 52000, balanceDate: today },
  });
  const xtb = xtbFile([
    ['Deposit', null, `${last}-01-05T08:00:00`, 20000, 'Blik'],
    ['Stock purchase', 'AAA.PL', `${last}-01-05T10:00:00`, -10000, 'OPEN BUY 100 @ 100.00'],
    ['Stock purchase', 'AAA.PL', `${last}-06-03T10:00:00`, -5000, 'OPEN BUY 50 @ 100.00'],
  ]);
  expect((await upload(page.request, xtb)).ok()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Hipoteka',
      bank: 'Bank Przykład',
      amount: 300000,
      firstDue: `${last - 2}-03-10`,
      months: 360,
      rate: 7,
      kind: 'equal',
    },
  });
  expect(loan.ok()).toBe(true);
  return { accountId: imp.accountId as number, loanId: (await loan.json()).id as number };
}

const report = async (page: Page, year: number) =>
  (await page.request.get(`/api/reports/${year}?day=${today}`)).json();

test('the parts of the growth add up to the change to the grosz', async ({ page }) => {
  await seed(page);
  for (const year of [last, thisYear]) {
    const r = await report(page, year);
    expect(r.net.start).toBe(`${year - 1}-12-31`);
    expect(cents(r.net.saved) + cents(r.net.gains)).toBe(cents(r.net.change));
    const q = r.net.quarters.slice(1);
    for (const key of ['change', 'saved', 'gains'] as const) {
      expect(q.reduce((s: number, x: Record<string, number>) => s + cents(x[key]), 0)).toBe(
        cents(r.net[key]),
      );
    }
    const first = r.net.quarters[0].total;
    const end = r.net.quarters.at(-1).total;
    expect(cents(end) - cents(first)).toBe(cents(r.net.change));
  }
});

test('the numbers match the dashboard, transactions, investments and loans', async ({ page }) => {
  const { loanId } = await seed(page);
  const r = await report(page, thisYear);

  const dashboard = await (await page.request.get(`/api/dashboard?day=${today}`)).json();
  expect(r.net.points.at(-1).total).toBeCloseTo(dashboard.accounts.balance + dashboard.investments.value, 2);

  const month = `${last}-08`;
  const totals = await (
    await page.request.get(`/api/bank/transactions/totals?from=${month}-01&to=${month}-31`)
  ).json();
  const past = await report(page, last);
  const august = past.flow.months.find((m: { month: string }) => m.month === month);
  expect([august.income, august.expenses]).toEqual([totals.income, totals.expenses]);
  const year = await (
    await page.request.get(`/api/bank/transactions/totals?from=${last}-01-01&to=${last}-12-31`)
  ).json();
  expect([past.flow.total.income, past.flow.total.expenses]).toEqual([year.income, year.expenses]);

  const categories: { id: number; name: string }[] = await (
    await page.request.get('/api/bank/categories')
  ).json();
  const food = categories.find((c) => c.name === 'Jedzenie')!;
  const foodYear = await (
    await page.request.get(
      `/api/bank/transactions/totals?from=${last}-01-01&to=${last}-12-31&category=${food.id}`,
    )
  ).json();
  const foodRow = past.categories.rows.find((c: { id: number }) => c.id === food.id);
  expect(foodRow.average).toBe(Math.round((foodYear.expenses / 12) * 100) / 100);

  const series = await (await page.request.get('/api/investments/series')).json();
  const at = (d: string) => {
    const i = series.dates.findLastIndex((x: string) => x <= d);
    return i < 0 ? 0 : series.value[i] - series.cost[i] + series.realized[i] + series.income[i];
  };
  expect(past.net.gains).toBeCloseTo(at(`${last}-12-31`) - at(`${last - 1}-12-31`), 2);

  const loan = await (await page.request.get(`/api/loans/${loanId}`)).json();
  expect(r.loans.total.interest).toBe(loan.status.paidInterest);
  expect(r.loans.total.count).toBe(loan.status.paidCount);
  expect(r.loans.loans[0].balance).toBe(loan.status.balance);
});

test('a statement that starts late is said so, not counted as zero', async ({ page }) => {
  await signUp(page);
  const imp = await (
    await uploadBank(
      page.request,
      mbankFile([
        [`${last}-05-20`, 'BIEDRONKA 1', '', -300],
        [`${last}-03-14`, 'Wynagrodzenie', 'Firma Przykład', 5000],
      ]),
    )
  ).json();
  await page.request.patch(`/api/bank/accounts/${imp.accountId}`, {
    data: { balance: 9000, balanceDate: `${last}-06-30` },
  });
  const r = await report(page, last);
  expect(r.net.missing).toEqual([{ name: expect.any(String), since: `${last}-03-13` }]);
  expect(r.net.points.slice(0, 3).map((p: { total: number | null }) => p.total)).toEqual([null, null, null]);
  expect(r.net.start).toBe(`${last}-03-31`);
  expect(r.flow.months[0].income).toBeNull();
  expect(r.flow.months[2]).toMatchObject({ income: 5000, complete: false });

  await page.goto(`/reports?year=${last}`);
  await expect(page.getByText('Brak danych z początku roku.')).toBeVisible();
  await expect(page.getByText(`Wzrost liczymy od 31 mar ${last}, a nie od zera.`)).toBeVisible();
  await page.getByRole('button', { name: 'Wpływy i wydatki' }).click();
  await expect(page.getByText('Wyciągi zaczynają się 14 mar')).toBeVisible();
  await page.getByText('Miesiąc po miesiącu', { exact: true }).click();
  await expect(page.getByRole('row', { name: new RegExp(`styczeń ${last} brak danych`) })).toBeVisible();
});

test('every tab tells its year, with charts readable by keyboard on a phone @phone', async ({ page }) => {
  await seed(page);
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Raporty', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Skąd wzrost' })).toBeVisible();
  await expect(page.getByTestId('growth-total')).toBeVisible();
  await noSidewaysScroll(page);

  await expect(page.getByText('Metoda oszczędzania')).toHaveCount(0);
  // The year changes by keyboard too.
  const picked = page.getByLabel('Rok', { exact: true });
  await expect(picked.locator('option').first()).toHaveText(`${last + 1}, do dziś`);
  await picked.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(new RegExp(`year=${last}`));

  const tabs = page.getByRole('group', { name: 'Zakładka raportu' });
  await tabs.getByRole('button', { name: 'Wpływy i wydatki' }).click();
  await expect(page).toHaveURL(/view=flow/);
  const chart = page.getByRole('slider', { name: `Wpływy i wydatki w każdym miesiącu roku ${last}` });
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute(
    'aria-valuetext',
    /^styczeń \d{4}, wpływy 10\s000\szł, wydatki 2\s660\szł, odłożone 7\s340\szł$/,
  );
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', /^luty/);
  await expect(page.getByRole('row', { name: /kwiecień/ })).toHaveCount(0);
  await page.getByText('Miesiąc po miesiącu', { exact: true }).click();
  await expect(page.getByRole('row', { name: /kwiecień/ })).toContainText('13 000,00');
  await noSidewaysScroll(page);

  await tabs.getByRole('button', { name: 'Kategorie' }).click();
  await expect(page.getByRole('list', { name: /Średnie wydatki w miesiącu/ })).toContainText('Jedzenie');
  await noSidewaysScroll(page);

  await tabs.getByRole('button', { name: 'Kredyty' }).click();
  await expect(page.getByRole('slider', { name: 'Raty zapłacone w każdym roku' })).toBeVisible();
  await noSidewaysScroll(page);

  await tabs.getByRole('button', { name: 'Rok w pigułce' }).click();
  await expect(page.getByText('Najdroższy miesiąc')).toBeVisible();
  await expect(page.getByText(/^grudzień \d{4}$/).first()).toBeVisible();
  await noSidewaysScroll(page);
});

test('income and spending also show the last 12 months, in the file too', async ({ page }) => {
  await seed(page);
  const r = await report(page, thisYear);
  expect(r.rolling.months).toHaveLength(12);
  expect(r.rolling.months.at(-1).month).toBe(today.slice(0, 7));
  expect(r.rolling.months[0].month).toBe(
    new Date(Date.UTC(thisYear, Number(today.slice(5, 7)) - 12, 1)).toISOString().slice(0, 7),
  );
  expect((await report(page, last)).rolling).toBeNull();
  const month = r.flow.months.at(-1);
  expect(r.rolling.months.at(-1)).toEqual(month);

  await page.goto('/reports?view=flow');
  const years = page.getByLabel('Rok', { exact: true });
  await years.selectOption('Ostatnie 12 miesięcy');
  await expect(page).toHaveURL(/range=12m/);
  await page.getByText('Miesiąc po miesiącu', { exact: true }).click();
  await expect(page.getByRole('row', { name: /^Razem/ })).toContainText(
    r.rolling.total.income.toLocaleString('pl-PL', { minimumFractionDigits: 2 }),
  );
  const link = page.locator('a[download]');
  const text = await (await page.request.get((await link.getAttribute('href'))!)).text();
  expect(text).toContain('Raport za ostatnie 12 miesięcy');
  expect(text).toContain(r.rolling.total.expenses.toFixed(2).replace('.', ','));

  // Another report tells of a year again.
  await page
    .getByRole('group', { name: 'Zakładka raportu' })
    .getByRole('button', { name: 'Kategorie' })
    .click();
  await expect(years.locator('option')).not.toContainText(['Ostatnie 12 miesięcy']);
  await expect(years.locator('option:checked')).toHaveText(`${thisYear}, do dziś`);
});

test('each tab downloads as CSV with the numbers shown', async ({ page }) => {
  await seed(page);
  const r = await report(page, last);
  for (const tab of ['wealth', 'flow', 'categories', 'loans', 'year']) {
    const res = await page.request.get(`/api/reports/${last}/csv?tab=${tab}&day=${today}`);
    expect(res.status(), tab).toBe(200);
    expect(res.headers()['content-disposition']).toContain(`report-${last}-${tab}.csv`);
    const text = await res.text();
    if (tab === 'flow') expect(text).toContain(r.flow.total.expenses.toFixed(2).replace('.', ','));
    if (tab === 'wealth') expect(text).toContain(r.net.change.toFixed(2).replace('.', ','));
  }
  expect((await page.request.get(`/api/reports/${last}/csv?tab=inne`)).status()).toBe(400);
  expect((await page.request.get(`/api/reports/${thisYear + 1}`)).status()).toBe(400);
});

test('a home without any data gets a picture and what to do, not a line at zero', async ({ page }) => {
  await signUp(page);
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Za mało danych na raport' })).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: 'Wgraj wyciąg' })).toBeVisible();
  await expect(page.locator('ui-time-chart')).toHaveCount(0);
});

test('net wealth: the chart, the table, the file and the loans agree @phone', async ({ page }) => {
  const { loanId } = await seed(page);
  const r = await report(page, thisYear);
  const loan = await (await page.request.get(`/api/loans/${loanId}`)).json();
  const now = r.net.points.at(-1);
  expect(now.debt).toBe(loan.status.balance);
  for (const p of r.net.points) expect(cents(p.net)).toBe(cents(p.total) - cents(p.debt));
  expect(now.net).toBeLessThan(0);
  expect(r.net.home).toBeNull();

  await page.goto('/reports');
  const card = page.getByTestId('net-wealth');
  const said = (x: number) =>
    new RegExp(
      x
        .toLocaleString('pl-PL', { minimumFractionDigits: 2, useGrouping: 'always' })
        .replace('-', '−')
        .replace(/\s/g, '\\s'),
    );
  await expect(card.locator('.big')).toHaveText(said(now.net));
  const chart = card.getByRole('slider', { name: 'Majątek netto na koniec każdego miesiąca' });
  await expect(chart).toHaveAttribute('aria-valuetext', /Majątek netto −/);
  await expect(card.locator('tbody tr')).toHaveCount(r.net.points.length);
  await expect(card.locator('tbody tr').first()).toContainText(said(r.net.points[0].net));
  await expect(card.locator('tbody tr').last()).toContainText(said(now.net));
  await noSidewaysScroll(page);
  const file = await (await page.request.get(`/api/reports/${thisYear}/csv?tab=wealth&day=${today}`)).text();
  for (const p of r.net.points) {
    const row = file.split('\n').find((l) => l.startsWith(p.date) && l.split(';').length === 6)!;
    expect(row.trim().split(';').slice(-2)).toEqual(
      [p.debt, p.net].map((x: number) => x.toFixed(2).replace('.', ',')),
    );
  }

  // The value of a home moves its own line alone.
  await page.request.put(`/api/loans/${loanId}`, {
    data: {
      name: 'Hipoteka',
      bank: 'Bank Przykład',
      amount: 300000,
      firstDue: `${last - 2}-03-10`,
      months: 360,
      rate: 7,
      kind: 'equal',
      homeValue: 600000,
    },
  });
  const after = await report(page, thisYear);
  expect(after.net.points).toEqual(r.net.points);
  expect(after.net.home).toEqual({ value: 600000, net: Math.round((now.net + 600000) * 100) / 100 });
  expect((await report(page, last)).net.home).toBeNull();
  await page.reload();
  await expect(card).toContainText('Razem z wartością domu');
});

test('without a loan there is no net wealth, and one seen as a balance gives nothing away', async ({
  browser,
  page,
}) => {
  const { loanId } = await seed(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const other = await browser.newPage();
  await signUp(other);
  const id = await joinHousehold(other, householdId, 'viewer');
  const full = await report(other, last);
  expect(full.net.points[0].debt).toBeGreaterThan(0);
  for (const level of ['balance', 'hidden'] as const) {
    await setLevel(id, 'loan', loanId, level);
    const r = await report(other, last);
    expect(r.net.points.map((p: { debt: number }) => p.debt)).toEqual(r.net.points.map(() => 0));
    expect(r.loans.loans).toEqual([]);
    expect(r.skipped.balanceOnly).toBe(level === 'balance' ? 1 : 0);
  }
  await other.goto('/reports');
  await expect(other.getByText('Oszczędności i inwestycje').first()).toBeVisible();
  await expect(other.getByTestId('net-wealth')).toHaveCount(0);
});

test('how long the money lasts follows the dashboard, and numbers typed for a try are gone after a reload @phone', async ({
  page,
}) => {
  await seed(page);
  const { runway: w, rolling } = await report(page, thisYear);
  const dashboard = await (await page.request.get(`/api/dashboard?day=${today}`)).json();
  expect(w.have).toBeCloseTo(dashboard.accounts.balance + dashboard.investments.value, 2);
  expect(w).toMatchObject({ spending: rolling.average.expenses, months: rolling.average.months });
  expect((await report(page, last)).runway).toBeNull();

  await page.goto('/reports');
  const card = page.getByTestId('runway');
  const whole = (x: number) =>
    new RegExp(
      `${Math.round(x).toLocaleString('pl-PL', { useGrouping: 'always' }).replace(/\s/g, '\\s')}\\szł`,
    );
  await expect(card).toContainText(whole((w.spending * 12) / 0.04));
  await expect(card).toContainText(`pełne miesiące: ${w.months}.`);
  await noSidewaysScroll(page);
  await card.getByLabel('Wydatki miesięcznie').fill('1000');
  await expect(card).toContainText(whole(300_000));
  await card.getByLabel('Wypłacane w roku').fill('3');
  await expect(card).toContainText(whole(400_000));
  const months = Math.floor(w.have / 1000);
  expect(months).toBeGreaterThan(24);
  await expect(card).toContainText(new RegExp(`Wystarczy na\\s*${Math.floor(months / 12)}\\s(lata|lat)`));
  await card.getByLabel('Wydatki miesięcznie').fill('');
  await expect(card.getByText('Kwota FIRE')).toHaveCount(0);
  await page.reload();
  await expect(card).toContainText(whole((w.spending * 12) / 0.04));
});

test('without a full month the spending is asked for; PPK and accounts of others not seen in full stay out', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const imp = await (await uploadBank(page.request, mbankFile([[today, 'Zakupy', 'Sklep', -10]]))).json();
  await page.request.patch(`/api/bank/accounts/${imp.accountId}`, {
    data: { balance: 24_000, balanceDate: today },
  });
  await page.goto('/reports');
  const card = page.getByTestId('runway');
  await expect(card).toContainText('Wpisz, ile wydajesz w miesiącu');
  await expect(card.getByText('Kwota FIRE')).toHaveCount(0);
  await card.getByLabel('Wydatki miesięcznie').fill('2000');
  await expect(card).toContainText(/Wystarczy na\s*1\srok/);

  const ppk = await page.request.post('/api/imports/broker', {
    multipart: {
      file: xtbFile([['Stock purchase', 'AAA.PL', '2024-01-05T10:00:00', -500, 'OPEN BUY 5 @ 100']], '77'),
      wrapper: 'ppk',
    },
  });
  expect(ppk.ok()).toBe(true);
  const r = await report(page, thisYear);
  expect(r.net.points.at(-1).total).toBeGreaterThan(24_000);
  expect(r.runway.have).toBe(24_000);

  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const other = await browser.newPage();
  await signUp(other);
  const id = await joinHousehold(other, householdId, 'viewer');
  expect((await report(other, thisYear)).runway.have).toBe(24_000);
  await setLevel(id, 'bank', imp.accountId, 'balance');
  expect((await report(other, thisYear)).runway.have).toBe(0);
});
