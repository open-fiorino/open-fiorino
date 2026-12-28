import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import {
  headerAction,
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  setLevel,
  signUp,
  uploadBank,
} from './helpers';

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
const first = `${month}-01`;
/** A day of the month before this one. */
const before = (n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  d.setUTCDate(n);
  return d.toISOString().slice(0, 10);
};

/** `−1 234,50 zł` as -1234.5; a dash as nothing. */
const amount = (text: string) => {
  const digits = text
    .replace(/[^\d,−-]/g, '')
    .replace('−', '-')
    .replace(',', '.');
  return digits === '' || digits === '-' ? 0 : Number(digits);
};
const amountOf = async (l: Locator) => amount((await l.textContent()) ?? '');
/** An amount as the app writes it, whatever spaces it uses. */
const z = (text: string) => new RegExp(text.replace(/[+]/g, '\\+').replace(/ /g, '\\s'));
const plain = (text: string | null) => (text ?? '').replace(/\s/g, '');
const zl = (x: number) =>
  `${x < 0 ? '−' : ''}${Math.abs(x)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}zł`.replace(/\s/g, '');

async function add(
  page: Page,
  accountId: number | undefined,
  date: string,
  value: number,
  description: string,
) {
  const r = await page.request.post('/api/bank/transactions', {
    data: { accountId, date, amount: value, description },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).id as number;
}

async function newAccount(page: Page, name: string, currency = 'PLN') {
  const r = await page.request.post('/api/bank/accounts', { data: { name, currency } });
  expect(r.ok()).toBe(true);
  return (await r.json()).id as number;
}

const setBalance = (page: Page, id: number, balance: number, balanceDate = today) =>
  page.request.patch(`/api/bank/accounts/${id}`, { data: { balance, balanceDate } });

test('Saving opens with all accounts, one opens and leads back, and the summary equals the list @phone', async ({
  page,
}) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile([
      [first, 'LIDL 22', 'Lidl', -120.5, 5879.5],
      [first, 'Wynagrodzenie', 'Firma Przykład', 5000],
    ]),
  );
  await uploadBank(
    page.request,
    mbankFile(
      [[first, 'Czynsz', 'Spółdzielnia Przykład', -300, 700]],
      '22 1140 2004 0000 3002 0000 0002',
      'b.csv',
    ),
  );
  await add(page, undefined, first, -40, 'Targ');
  const [cash] = (await (await page.request.get('/api/bank/accounts')).json()).filter(
    (a: { cash: boolean }) => a.cash,
  );
  await setBalance(page, cash.id, 200);

  await page.goto('/dashboard');
  if (page.viewportSize()!.width < 960)
    await page
      .getByRole('navigation', { name: 'Nawigacja', exact: true })
      .getByRole('link', { name: 'Oszczędzanie' })
      .click();
  else
    await page
      .getByRole('navigation', { name: 'Główna nawigacja' })
      .getByRole('link', { name: 'Konta' })
      .click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByRole('heading', { name: 'Konta', level: 1 })).toBeVisible();

  await expect(page.getByTestId('total')).toContainText(z('6 779,50 zł'));
  await expect(page.getByTestId('income')).toContainText(z('+5 000,00 zł'));
  await expect(page.getByTestId('expenses')).toContainText(z('−460,50 zł'));
  const balances = page.locator('main tbody tr td.key');
  await expect(balances).toHaveCount(3);
  const rows = await Promise.all((await balances.all()).map(amountOf));
  expect(rows.reduce((s, x) => s + x, 0)).toBeCloseTo(6779.5, 2);
  expect(await amountOf(page.getByTestId('sum'))).toBe(6779.5);
  expect(await amountOf(page.getByTestId('sum-income'))).toBe(5000);
  expect(await amountOf(page.getByTestId('sum-expenses'))).toBe(-460.5);
  await expect(page.getByTestId('sum-label')).toHaveText('Razem');
  await noSidewaysScroll(page);

  await page.getByRole('link', { name: 'mBank …0001' }).click();
  await expect(page).toHaveURL(/\/accounts\/\d+$/);
  await expect(page.getByRole('heading', { name: 'mBank …0001', level: 1 })).toBeVisible();
  await expect(page.getByTestId('balance')).toContainText(z('5 879,50 zł'));
  await expect(page.getByTestId('income')).toContainText(z('+5 000,00 zł'));
  await expect(page.getByTestId('expenses')).toContainText(z('−120,50 zł'));
  const list = page.locator('app-transaction-list');
  await expect(list.getByRole('row', { name: /Lidl/ })).toBeVisible();
  await expect(list.getByRole('row', { name: /Czynsz|Targ/ })).toHaveCount(0);
  await expect(list.locator('tfoot')).toContainText(z('+4 879,50 zł'));
  await noSidewaysScroll(page);

  await page.locator('app-header .path').getByRole('link', { name: 'Konta' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByTestId('total')).toContainText(z('6 779,50 zł'));
});

test('an account without a balance, in euro, cash and of a business show as they count', async ({ page }) => {
  await signUp(page);
  const bills = await newAccount(page, 'Rachunki');
  await add(page, bills, first, -80, 'Prąd');
  const euro = await newAccount(page, 'Konto w euro', 'EUR');
  // Rates are fetched for the days of transactions in a currency.
  await add(page, euro, first, 20, 'Zwrot');
  await setBalance(page, euro, 100);
  await add(page, undefined, first, -10, 'Lody');
  const [cash] = (await (await page.request.get('/api/bank/accounts')).json()).filter(
    (a: { cash: boolean }) => a.cash,
  );
  await setBalance(page, cash.id, 50);
  const firm = await newAccount(page, 'Konto firmy');
  await setBalance(page, firm, 1000);
  const business = await page.request.post('/api/businesses', {
    data: { name: 'Firma Oli', accountId: firm, tax: 'lump', lumpRate: 8.5, zus: 'full', vat: 'monthly' },
  });
  expect(business.ok(), await business.text()).toBe(true);
  // Fake NBP rates: 4 zł for a euro.
  await expect
    .poll(
      async () =>
        (await (await page.request.get('/api/bank/accounts')).json()).find(
          (a: { id: number }) => a.id === euro,
        ).pln,
      {
        timeout: 20_000,
      },
    )
    .toBe(400);

  await page.goto('/accounts');
  const row = (name: string) => page.getByRole('row', { name: new RegExp(name) });
  await expect(row('Rachunki').getByRole('button', { name: 'Podaj saldo' })).toBeVisible();
  await expect(page.getByText('Suma pomija Rachunki: nie znamy salda.')).toBeVisible();
  await expect(row('Konto w euro')).toContainText('100,00 EUR');
  await expect(row('Konto w euro')).toContainText(z('400,00 zł'));
  await expect(row('Gotówka')).toContainText(z('50,00 zł'));
  await expect(row('Konto firmy')).toContainText('firmowe');
  await expect(page.getByText('Suma pomija konta firmy: Konto firmy. Ich księgi są osobno.')).toBeVisible();
  await expect(page.getByTestId('total')).toContainText(z('450,00 zł'));
  await expect(page.getByTestId('expenses')).toContainText(z('−90,00 zł'));
  expect(await amountOf(page.getByTestId('sum'))).toBe(450);
  await expect(page.getByTestId('sum-label')).toHaveText('Razem bez kont firmy');

  await row('Rachunki').getByRole('button', { name: 'Podaj saldo' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Saldo w złotych').fill('300');
  await dialog.getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByText('Saldo zapisane.')).toBeVisible();
  await expect(page.getByTestId('total')).toContainText(z('750,00 zł'));
  await expect(page.getByText(/nie znamy salda/)).toHaveCount(0);
  await expect(row('Rachunki')).toContainText(z('300,00 zł'));
});

test('"Saldo po" stays right with a search, on the second page and after a removed transaction', async ({
  page,
}) => {
  await signUp(page);
  const id = await newAccount(page, 'Konto Oli');
  const moves: { id: number; date: string; value: number; name: string }[] = [];
  for (let i = 1; i <= 55; i++) {
    const date = before(1 + (i % 28));
    const value = i % 10 === 0 ? 1000 : -i;
    const name = `Zakup-${String(i).padStart(2, '0')}`;
    moves.push({ id: await add(page, id, date, value, name), date, value, name });
  }
  const known = { amount: 5000, date: before(14) };
  expect((await setBalance(page, id, known.amount, known.date)).ok()).toBe(true);
  /** The balance right after each one, from the known balance at the end of its day. */
  const after = (name: string) => {
    const order = [...moves].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const upTo = order.findIndex((m) => m.name === name);
    const sum = (ms: typeof moves) => ms.reduce((s, m) => s + m.value, 0);
    return known.amount + sum(order.slice(0, upTo + 1)) - sum(order.filter((m) => m.date <= known.date));
  };
  const cell = (name: string) =>
    page
      .getByRole('row', { name: new RegExp(name) })
      .locator('td')
      .last();
  const check = async (name: string) =>
    expect.poll(async () => plain(await cell(name).textContent())).toBe(zl(after(name)));

  await page.goto(`/accounts/${id}`);
  await expect(page.getByRole('columnheader', { name: 'Saldo po' })).toBeVisible();
  const newest = [...moves].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0]!;
  await check(newest.name);
  expect(plain(await page.getByTestId('balance').textContent())).toContain(zl(after(newest.name)));

  await page.getByRole('searchbox', { name: 'Szukaj transakcji' }).fill('Zakup-2');
  await expect(page.getByRole('row', { name: /Zakup-3/ })).toHaveCount(0);
  for (const name of ['Zakup-20', 'Zakup-27']) await check(name);
  await page.getByRole('searchbox', { name: 'Szukaj transakcji' }).fill('');

  await page.getByRole('button', { name: 'Następna strona' }).click();
  const oldest = [...moves].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).slice(0, 2);
  for (const m of oldest) await check(m.name);

  const gone = moves.find((m) => m.date > known.date && m.value < 0)!;
  expect((await page.request.delete(`/api/bank/transactions/${gone.id}`)).ok()).toBe(true);
  moves.splice(moves.indexOf(gone), 1);
  await page.reload();
  await page.getByRole('button', { name: 'Następna strona' }).click();
  for (const m of oldest) await check(m.name);
  await page.getByRole('button', { name: 'Poprzednia strona' }).click();
  await check([...moves].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0]!.name);

  await page.getByRole('button', { name: 'Kwota', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Saldo po' })).toHaveCount(0);
});

async function person(browser: Browser, name: string) {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, id: me.id as number, householdId: me.householdId as number };
}

type Chart = { dates: string[]; values: number[] };
const step = (c: Chart, day: string) => {
  const i = c.dates.indexOf(day);
  return Math.round((c.values[i]! - c.values[i - 1]!) * 100) / 100;
};

test('only the balance, a child and a hidden purchase give away no transaction, chart or sum', async ({
  browser,
}) => {
  const jan = await person(browser, 'Jan');
  const ela = await person(browser, 'Ela');
  const kid = await person(browser, 'Kuba');
  await joinHousehold(ela.page, jan.householdId, 'owner');
  await joinHousehold(kid.page, jan.householdId, 'child');
  const account = await newAccount(jan.page, 'Konto Jana');
  await add(jan.page, account, before(5), 3000, 'Wynagrodzenie');
  const watch = await add(jan.page, account, before(17), -389.37, 'Zegarek');
  await add(jan.page, account, first, -50, 'Apteka');
  await setBalance(jan.page, account, 4000);

  for (const p of [ela, kid]) await setLevel(p.id, 'bank', account, 'balance');
  for (const p of [ela, kid]) {
    const one = await (await p.page.request.get(`/api/bank/accounts/${account}`)).json();
    expect(one).toMatchObject({
      level: 'balance',
      balance: 4000,
      chart: null,
      days: null,
      income: null,
      expenses: null,
      count: null,
    });
    const list = await (await p.page.request.get(`/api/bank/transactions?account=${account}`)).json();
    expect(list.total).toBe(0);
    const asked: string[] = [];
    p.page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await p.page.goto(`/accounts/${account}`);
    await expect(p.page.getByTestId('balance')).toContainText(z('4 000,00 zł'));
    await expect(p.page.getByText('Widzisz tylko saldo tego konta.')).toBeVisible();
    await p.page.waitForLoadState('networkidle');
    expect(asked).toContain(`/api/bank/accounts/${account}`);
    expect(asked.filter((u) => /^\/api\/bank\/(categories|personal)/.test(u))).toEqual([]);
    p.page.removeAllListeners('request');
    await expect(p.page.getByTestId('income')).toHaveCount(0);
    await expect(p.page.locator('ui-time-chart')).toHaveCount(0);
    await expect(p.page.locator('app-transaction-list')).toHaveCount(0);
    await p.page.goto('/accounts');
    await expect(p.page.getByRole('row', { name: /Konto Jana/ })).toContainText(z('4 000,00 zł'));
  }
  await setLevel(kid.id, 'bank', account, 'hidden');
  expect((await kid.page.request.get(`/api/bank/accounts/${account}`)).status()).toBe(404);

  await setLevel(ela.id, 'bank', account, 'full');
  const hidden = await jan.page.request.put(`/api/bank/transactions/${watch}/privacy`, {
    data: { hiddenFrom: [ela.id], until: null },
  });
  expect(hidden.ok()).toBe(true);
  const his: Chart = (await (await jan.page.request.get(`/api/bank/accounts/${account}`)).json()).chart;
  const hers: Chart = (await (await ela.page.request.get(`/api/bank/accounts/${account}`)).json()).chart;
  expect(step(his, before(17))).toBe(-389.37);
  expect(step(hers, before(17))).toBe(0);
  expect(hers.values.at(-1)).toBe(his.values.at(-1));
  type Day = { date: string; amount: number };
  const hersDays: Day[] = (await (await ela.page.request.get(`/api/bank/accounts/${account}`)).json()).days;
  expect(hersDays.find((d) => d.date === before(17))).toBeUndefined();
  expect(hersDays.find((d) => d.date === before(1))?.amount).toBe(-389.37);
  const list = await (await ela.page.request.get(`/api/bank/transactions?account=${account}`)).json();
  expect(list.items.map((t: { id: number }) => t.id)).not.toContain(watch);
  const personal = list.items.find((t: { personal: boolean }) => t.personal);
  expect(personal).toMatchObject({ date: before(1), amount: -389.37 });
  expect(typeof personal.after).toBe('number');
});

test('name, balance and removal with undo from the screen of an account', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([[first, 'LIDL 22', 'Lidl', -20, 980]]));
  const [account] = await (await page.request.get('/api/bank/accounts')).json();
  await page.goto(`/accounts/${account.id}`);

  await (await headerAction(page, 'Zmień nazwę')).click();
  await page.getByRole('dialog').getByLabel('Nazwa').fill('Konto domowe');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Nazwa zmieniona.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Konto domowe', level: 1 })).toBeVisible();

  await (await headerAction(page, 'Zmień saldo')).click();
  await page.getByRole('dialog').getByLabel('Saldo w złotych').fill('2500');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByText('Saldo zapisane.')).toBeVisible();
  await expect(page.getByTestId('balance')).toContainText(z('2 500,00 zł'));

  await (await headerAction(page, 'Usuń konto')).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usuń konto' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByText(/usunięte\. Możesz to cofnąć/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Konto domowe' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByRole('link', { name: 'Konto domowe' })).toBeVisible();
});

test('with a possible duplicate "Razem" of an account follows its balance and a notice counts it until decided', async ({
  page,
}) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile([
      [before(10), 'Wynagrodzenie', 'Firma Przykład', 5000],
      [first, 'Restauracja Przykład', '', -80],
    ]),
  );
  await uploadBank(
    page.request,
    mbankFile([[first, 'RESTAURACJA PRZYKLAD 12', '', -80]], undefined, 'drugi.csv'),
  );
  const [account] = await (await page.request.get('/api/bank/accounts')).json();
  expect(account.duplicates).toBe(1);
  expect((await setBalance(page, account.id, 1000)).ok()).toBe(true);

  await page.goto(`/accounts/${account.id}`);
  const notice = page.getByTestId('duplicates');
  await expect(notice).toContainText('pomijają możliwe duplikaty (1)');
  await expect(page.getByTestId('expenses')).toContainText(z('−80,00 zł'));
  const list = page.locator('app-transaction-list');
  const after = async (name: string) =>
    amountOf(
      list
        .getByRole('row', { name: new RegExp(name) })
        .locator('td')
        .last(),
    );
  await expect(list.getByRole('columnheader', { name: 'Saldo po' })).toBeVisible();
  const total = list.locator('tfoot td.key');
  await expect(total).toContainText(z('+4 840,00 zł'));
  // The change of the balance: after the newest one, less the balance before the oldest one.
  const change = (await after('RESTAURACJA PRZYKLAD 12')) - ((await after('Wynagrodzenie')) - 5000);
  expect(await amountOf(total)).toBeCloseTo(change, 2);

  await page.getByRole('button', { name: 'Szczegóły: RESTAURACJA PRZYKLAD 12' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'To osobna transakcja' }).click();
  await expect(page.getByText('Zapisane. To osobna transakcja.')).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId('expenses')).toContainText(z('−160,00 zł'));
  await expect(total).toContainText(z('+4 840,00 zł'));
});

test('on a phone "Usuń konto" is no wider than the other actions and stands last @phone', async ({
  page,
}, info) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([[first, 'LIDL 22', 'Lidl', -20, 980]]));
  const [account] = await (await page.request.get('/api/bank/accounts')).json();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/accounts/${account.id}`);
  await headerAction(page, 'Usuń konto');
  const acts = await page
    .locator('app-header .acts')
    .locator('[appMain], [appMore]')
    .evaluateAll((all) =>
      all
        .map((e) => ({ name: e.textContent!.trim(), r: e.getBoundingClientRect() }))
        .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
        .map((e) => ({ name: e.name, width: e.r.width })),
    );
  expect(acts.map((a) => a.name)).toEqual(['Zmień nazwę', 'Zmień saldo', 'Usuń konto']);
  const widest = Math.max(...acts.slice(0, -1).map((a) => a.width));
  expect(acts.at(-1)!.width).toBeLessThanOrEqual(widest + 1);
  await info.attach('account-actions', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
});
