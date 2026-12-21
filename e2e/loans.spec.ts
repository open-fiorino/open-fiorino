import { expect, type Page, test } from '@playwright/test';
import { headerAction, loanView, mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const money = (x: number) =>
  new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: 'always',
  })
    .format(x)
    .replace(/\s/g, ' ') + ' zł';

const LOAN = {
  name: 'Mieszkanie',
  bank: 'Bank Przykładowy',
  amount: 300000,
  firstDue: '2024-01-15',
  months: 360,
  rate: 7.2,
  kind: 'equal',
};

async function addLoan(page: Page): Promise<number> {
  const r = await page.request.post('/api/loans', { data: LOAN });
  expect(r.ok()).toBe(true);
  return (await r.json()).id;
}

test('add a loan, read the schedule and record an overpayment @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/loans');
  await page.getByRole('main').getByRole('link', { name: 'Dodaj kredyt' }).first().click();

  await page.getByLabel('Nazwa').fill('Mieszkanie');
  await page.getByLabel('Bank').fill('Bank Przykładowy');
  await page.getByLabel('Kwota kredytu').fill('300000');
  await page.getByLabel('Data pierwszej raty').fill('2024-01-15');
  await page.getByLabel('Ostatnia rata').fill('2053-12-15');
  await expect(page.getByText('360 rat, czyli 30 lat')).toBeVisible();
  await page.getByLabel('Oprocentowanie').fill('7.2');
  await expect(page.getByText('2 036,36 zł')).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();

  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Dziś do spłaty/ })).toBeVisible();
  await expect(page.getByText(/raty to odsetki/)).toBeVisible();
  await noSidewaysScroll(page);

  await loanView(page, 'Harmonogram');
  await page.getByRole('button', { name: '2024' }).click();
  await expect(page.getByRole('rowheader', { name: /15 sty 2024 rata 1,/ })).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Nadpłata lub zmiana stopy' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Data').fill('2025-03-01');
  await dialog.getByLabel('Kwota nadpłaty').fill('20000');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await loanView(page, 'Przegląd');
  await expect(page.getByText(/Nadpłaty skracają kredyt o \d+\srat/)).toBeVisible();
  await loanView(page, 'Umowa i zmiany');
  await expect(page).toHaveURL(/view=terms/);
  await expect(page.getByText('Nadpłata, krótszy okres', { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
});

test('interest year by year, rate history and what each overpayment saved @phone', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.request.post(`/api/loans/${id}/events`, { data: { type: 'rate', date: '2024-07-01', rate: 9 } });
  const shorter = await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2024-10-20', amount: 30000, effect: 'shorter' },
  });
  await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2025-02-20', amount: 10000, effect: 'lower' },
  });
  const all = await (await page.request.get(`/api/loans/${id}`)).json();
  const first = all.events.find((e: { amount: number }) => e.amount === 30000);
  const second = all.events.find((e: { amount: number }) => e.amount === 10000);
  expect(shorter.ok()).toBe(true);

  await page.request.delete(`/api/loans/${id}/events/${first.id}`);
  const without = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(first.result.savedInterest).toBeCloseTo(without.totals.interest - all.totals.interest, 2);
  expect(first.result.fewerMonths).toBe(without.totals.count - all.totals.count);
  expect(first.result.fewerMonths).toBeGreaterThan(0);
  expect(second.result.fewerMonths).toBe(0);
  expect(second.result.lowerPayment).toBeGreaterThan(0);
  await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2024-10-20', amount: 30000, effect: 'shorter' },
  });

  await page.goto(`/loans/${id}?view=schedule`);
  const years = page.getByRole('slider', { name: 'Odsetki, kapitał i nadpłaty rok po roku' });
  await expect(years).toBeVisible();
  await years.focus();
  await page.keyboard.press('Home');
  await expect(years).toHaveAttribute(
    'aria-valuetext',
    /^2024, kapitał w ratach .+, nadpłaty 30\s000\szł, odsetki/,
  );
  await expect(
    page.getByText(/^Od \d+\s\S+\s\d{4} w racie będzie więcej kapitału niż odsetek\.$/),
  ).toBeVisible();

  await loanView(page, 'Umowa i zmiany');
  const rates = page
    .getByRole('table')
    .filter({ has: page.getByRole('columnheader', { name: 'Stopa', exact: true }) });
  await expect(rates.getByRole('row')).toHaveCount(3);
  await expect(rates.getByRole('row').nth(1)).toContainText('15 sty 2024');
  await expect(rates.getByRole('row').nth(1)).toContainText('7,2%');
  await expect(rates.getByRole('row').nth(1)).toContainText('2 036,36 zł');
  await expect(rates.getByRole('row').nth(2)).toContainText('15 lip 2024');
  await expect(rates.getByRole('row').nth(2)).toContainText('9%');

  await loanView(page, 'Umowa i zmiany');
  await expect(
    page.getByText(
      `${first.result.fewerMonths} rat mniej, ${money(first.result.savedInterest)} mniej odsetek`,
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      `Rata niższa o ${money(second.result.lowerPayment)}, ${money(second.result.savedInterest)} mniej odsetek`,
    ),
  ).toBeVisible();
  await noSidewaysScroll(page);
});

test('the calculator does not change the saved loan @phone', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const before = await (await page.request.get(`/api/loans/${id}`)).json();

  await page.goto(`/loans/${id}?view=calculators`);
  await expect(page.getByText(/o \d+\srat\S* wcześniej/)).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Ile zostanie do spłaty' })).toBeVisible();
  await expect(page.getByText(/^Z nadpłatą, koniec: /)).toBeVisible();
  const earlier = await page.getByText(/o \d+\srat\S* wcześniej/).textContent();
  await page.getByRole('slider', { name: 'Kwota nadpłaty, suwak' }).fill('1000');
  await expect(page.getByLabel('Kwota nadpłaty', { exact: true })).toHaveValue('1000');
  await expect(page.getByText(earlier!.trim(), { exact: true })).toHaveCount(0);

  await expect(page.getByTestId('verdict')).toContainText('Dziś więcej daje nadpłata');
  await expect(page.getByText(/Lokata musiałaby dawać 8,89%/)).toBeVisible();
  await expect(page.getByLabel('Lokata, rocznie')).toHaveAccessibleDescription(/EBC/);
  await page.getByLabel('Lokata, rocznie').fill('12');
  await expect(page.getByLabel('Lokata, rocznie')).toHaveAccessibleDescription('Twoja stawka');
  await expect(page.getByTestId('verdict')).toContainText('Dziś więcej daje odkładanie');
  await page.getByLabel('Wydatki w miesiącu').fill('5000');
  await page.getByLabel('Odłożone pieniądze').fill('4000');
  await expect(page.getByTestId('verdict')).toContainText('Najpierw poduszka');
  await expect(page.getByText(/Do trzech miesięcy brakuje 11\s000/)).toBeVisible();
  await noSidewaysScroll(page);

  const after = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(after).toEqual(before);
  expect(after.events).toEqual([]);
});

test('a rate change recalculates the installment', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const r = await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'rate', date: '2024-07-01', rate: 9 },
  });
  expect(r.ok()).toBe(true);
  const { schedule } = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(schedule[5]).toMatchObject({ rate: 7.2, payment: 2036.36 });
  expect(schedule[6].rate).toBe(9);
  expect(schedule[6].payment).toBeGreaterThan(2036.36);
  expect(schedule.at(-1).balance).toBe(0);
});

test('a new rate and the balance from the bank are recorded in the dialog', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}`);
  const dialog = page.getByRole('dialog', { name: 'Zapisz zmianę w kredycie' });
  const record = async (kind: string, day: string, field: string, value: string) => {
    await (await headerAction(page, 'Nadpłata lub zmiana stopy')).click();
    await dialog.getByRole('button', { name: kind, exact: true }).click();
    await dialog.getByLabel('Data').fill(day);
    await dialog.getByLabel(field, { exact: true }).fill(value);
    await dialog.getByRole('button', { name: 'Zapisz' }).click();
    await expect(dialog).toBeHidden();
  };
  await record('Oprocentowanie', '2024-07-01', 'Nowe oprocentowanie', '9');
  await record('Saldo z banku', '2024-08-20', 'Saldo z banku', '290000');
  const { events, schedule } = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(events).toMatchObject([
    { type: 'rate', date: '2024-07-01', rate: 9 },
    { type: 'balance', date: '2024-08-20', amount: 290000 },
  ]);
  expect(schedule[6].rate).toBe(9);
});

test('a future overpayment is refused with a hint', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const r = await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2099-01-01', amount: 1000, effect: 'shorter' },
  });
  expect(r.status()).toBe(400);
  expect((await r.json()).message).toContain('kalkulatorze');
});

test('an empty form explains what is missing', async ({ page }) => {
  await signUp(page);
  await page.goto('/loans/new');
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  await expect(page.getByLabel('Nazwa')).toBeFocused();
  await expect(page.getByLabel('Nazwa')).toHaveAccessibleDescription('Uzupełnij to pole');
  await expect(page.getByLabel('Data pierwszej raty')).toHaveAccessibleDescription('Wybierz datę');
  await page.getByLabel('Nazwa').fill('Dom');
  await expect(page.getByText('Uzupełnij to pole')).toHaveCount(2);
});

const PERIODIC = {
  ...LOAN,
  rate: 7.05,
  rateType: 'periodic',
  fixedUntil: '2025-06-30',
  indexName: 'WIBOR 6M',
  indexRate: 3.97,
  margin: 2.1,
};

test('editing a loan keeps its changes and the form preview matches the saved loan @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2025-03-01', amount: 20000, effect: 'shorter' },
  });
  await page.goto(`/loans/${id}`);
  await (await headerAction(page, 'Edytuj')).click();
  await expect(page.getByLabel('Nazwa')).toHaveValue('Mieszkanie');

  await page.getByRole('button', { name: 'Okresowo stałe' }).click();
  await page.getByLabel('Stała stopa').fill('7.05');
  await page.getByLabel('Stała do').fill('2025-06-30');
  await page.getByLabel('Wskaźnik', { exact: true }).fill('WIBOR 6M');
  await page.getByLabel('Wartość wskaźnika w prognozie').fill('3.97');
  await page.getByLabel('Marża banku').fill('2.1');
  await page.getByRole('button', { name: 'Więcej szczegółów' }).click();
  await page.getByLabel('Wartość mieszkania').fill('650000');
  const preview = page.locator('.preview');
  const expected = await (
    await page.request.get(`/api/loans/${id}/preview`, {
      params: { ...PERIODIC, homeValue: 650000 } as Record<string, string | number>,
    })
  ).json();
  await expect(preview.getByText(money(expected.payment)).first()).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();

  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByText(/potem WIBOR 6M plus marża 2,1%/)).toBeVisible();
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByText('Nadpłata, krótszy okres', { exact: true })).toBeVisible();
  const [saved] = await (await page.request.get('/api/loans')).json();
  for (const k of ['payment', 'balance', 'end', 'leftCount', 'totalInterest', 'firstPayment'])
    expect(saved[k], k).toEqual(expected[k]);
  expect(saved.homeValue).toBe(650000);
  await noSidewaysScroll(page);
});

test('a periodic rate switches to index plus margin and the forecast can change', async ({ page }) => {
  await signUp(page);
  const id = (await (await page.request.post('/api/loans', { data: PERIODIC })).json()).id;
  const d = await (await page.request.get(`/api/loans/${id}`)).json();
  const at = (date: string) => d.schedule.find((r: { date: string }) => r.date === date);
  expect(at('2025-06-15').rate).toBe(7.05);
  expect(at('2025-07-15').rate).toBe(6.07);
  expect(d.forecast).toEqual({ rate: 6.07, from: d.today });

  await page.goto(`/loans/${id}?view=terms`);
  await page.getByLabel('Wartość wskaźnika w prognozie').fill('5');
  await page.getByRole('button', { name: 'Zmień prognozę' }).click();
  await expect(page.getByText(/razem 7,1% rocznie/)).toBeVisible();
  const after = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(after.schedule.at(-1).rate).toBe(7.1);
  expect(after.schedule.find((r: { date: string }) => r.date === '2025-06-15').rate).toBe(7.05);
});

test('grace, bank balance and the overpayment fee', async ({ page }) => {
  await signUp(page);
  const id = (
    await (
      await page.request.post('/api/loans', {
        data: { ...LOAN, grace: 12, feePercent: 2, feeUntil: '2099-12-31' },
      })
    ).json()
  ).id;
  let d = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(d.schedule[11]).toMatchObject({ principal: 0, payment: 1800, balance: 300000 });
  expect(d.schedule[12].principal).toBeGreaterThan(0);
  expect(d.schedule).toHaveLength(360);

  const bad = await page.request.post('/api/loans', { data: { ...LOAN, grace: 360 } });
  expect((await bad.json()).fields.grace).toContain('Karencja');

  expect(
    (
      await page.request.post(`/api/loans/${id}/events`, {
        data: { type: 'balance', date: '2025-06-20', amount: 290000 },
      })
    ).status(),
  ).toBe(201);
  d = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(d.schedule.find((r: { date: string }) => r.date === '2025-06-15').balance).toBe(290000);
  expect(d.schedule.at(-1).balance).toBe(0);

  const sim = await (await page.request.get(`/api/loans/${id}/simulate?amount=10000`)).json();
  expect(sim.fee).toBe(200);
  expect(sim.net).toBeCloseTo(sim.savedInterest - 200, 2);
});

test('the annex calculator says when an annex does not pay', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const worse = await (await page.request.get(`/api/loans/${id}/annex?cost=2000&rate=7.5&months=60`)).json();
  expect(worse).toMatchObject({ verdict: 'no', payback: null });
  const better = await (await page.request.get(`/api/loans/${id}/annex?cost=1000&rate=6&months=60`)).json();
  expect(better.verdict).toBe('pays');

  await page.goto(`/loans/${id}?view=calculators`);
  await expect(page.getByLabel('Koszt aneksu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Czy wziąć aneks' }).click();
  await expect(page).toHaveURL(/tool=annex/);
  await page.getByLabel('Koszt aneksu').fill('2000');
  await page.getByLabel('Nowa stała stopa').fill('7.5');
  await page.getByRole('button', { name: 'Sprawdź aneks' }).click();
  await expect(page.getByText(/aneks się nie opłaca/)).toBeVisible();
  await expect(page.getByText('nigdy')).toBeVisible();
});

test('a loan paid out in tranches, with an insurance added to it, agrees with the bank @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/loans/new');
  await page.getByLabel('Nazwa').fill('Dom');
  await page.getByLabel('Kwota kredytu').fill('255000');
  await page.getByLabel('Data pierwszej raty').fill('2026-02-10');
  await page.getByLabel('Ostatnia rata').fill('2025-01-10');
  await expect(page.getByText('Ostatnia rata jest przed pierwszą')).toBeVisible();
  await page.getByLabel('Ostatnia rata').fill('2036-01-10');
  await page.getByLabel('Oprocentowanie', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Więcej szczegółów' }).click();
  await page
    .locator('app-payouts-field input[type=file]')
    .setInputFiles('integrations/pekao/examples/loan.csv');
  await expect(page.getByRole('group', { name: 'Wypłata 2' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Koszt 1' }).getByLabel('Kwota kosztu')).toHaveValue('5000');
  await expect(page.getByText(/Bez daty wypłaty zostaje 50\s000,00/)).toBeVisible();

  await page.getByRole('button', { name: 'Dodaj wypłatę' }).click();
  const planned = page.getByRole('group', { name: 'Wypłata 3' });
  const nextYear = `${new Date().getFullYear() + 1}-06-15`;
  await planned.getByLabel('Dzień wypłaty').fill(nextYear);
  await planned.getByLabel('Kwota').fill('50000');
  await expect(planned.getByText('planowana')).toBeVisible();
  await expect(page.getByText(/Zaplanowane 50\s000,00/)).toBeVisible();
  await page.getByLabel('Pierwsza pełna rata').fill('2026-08-10');
  await expect(page.getByLabel('Karencja')).toHaveValue('6');
  await page.getByLabel('Liczenie odsetek').selectOption({ label: '30/360: każdy miesiąc ma 30 dni' });
  await page.getByLabel(/Rata z dnia wolnego/).check();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  await expect(page.getByRole('heading', { name: 'Dom', exact: true })).toBeVisible();

  const id = Number(/loans\/(\d+)/.exec(page.url())![1]);
  const d = await (await page.request.get(`/api/loans/${id}`)).json();
  // The installment of all 255 000 from the first full one, although a part still waits.
  expect(d.schedule[6].payment).toBeCloseTo((255000 * 0.005) / (1 - 1.005 ** -114), 2);
  expect(d.schedule[5]).toMatchObject({ payment: 1025, principal: 0 });
  expect(d.schedule.at(-1).balance).toBe(0);
  expect(d.history).toHaveLength(7);

  await loanView(page, 'Harmonogram');
  await expect(page.getByTestId('compare-result')).toContainText('Zgadza się 6 z 7');
  await noSidewaysScroll(page);
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByText(/Inny koszt, doliczony do kredytu/)).toBeVisible();
  await noSidewaysScroll(page);
  await (await headerAction(page, 'Edytuj')).click();
  await expect(page.getByLabel('Ostatnia rata')).toHaveValue('2036-01-10');
  await expect(page.getByRole('group', { name: 'Wypłata 3' }).getByLabel('Kwota')).toHaveValue('50000');
});

test('a removed loan can be brought back with all it had, and its transactions stay @phone', async ({
  page,
}) => {
  await signUp(page);
  const { accountId } = await (
    await uploadBank(
      page.request,
      mbankFile(
        [['2026-02-16', 'SPLATA KREDYTU', '', -2036.36]],
        '11 1140 2004 0000 3002 0000 7003',
        'rata.csv',
      ),
    )
  ).json();
  const { id } = await (
    await page.request.post('/api/loans', {
      data: {
        ...LOAN,
        accountId,
        installments: [{ date: '2026-02-16', payment: 2036.36, principal: 300, balance: 290000 }],
      },
    })
  ).json();
  await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2025-03-01', amount: 20000, effect: 'shorter' },
  });
  const url = `/api/bank/transactions?account=${accountId}`;
  const [tx] = (await (await page.request.get(url)).json()).items;
  expect((await page.request.post(`/api/loans/${id}/payments`, { data: { txId: tx.id } })).status()).toBe(
    204,
  );
  const before = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(before.links).toMatchObject({ linked: 1 });

  await page.goto(`/loans/${id}`);
  await (await headerAction(page, 'Usuń kredyt')).click();
  const dialog = page.getByRole('dialog', { name: 'Usunąć Mieszkanie?' });
  await expect(dialog.getByText(/Transakcje na kontach zostaną/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Anuluj' }).click();
  await page.goto('/loans');
  await page.getByRole('link', { name: 'Mieszkanie' }).click();
  await (await headerAction(page, 'Usuń kredyt')).click();
  await dialog.getByRole('button', { name: 'Usuń kredyt' }).click();
  await expect(page.getByText(/Mieszkanie: usunięte/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toHaveCount(0);
  expect((await page.request.get(`/api/loans/${id}`)).status()).toBe(404);
  expect((await (await page.request.get(url)).json()).items).toHaveLength(1);
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  expect(await (await page.request.get(`/api/loans/${id}`)).json()).toEqual(before);
  expect((await page.request.post(`/api/loans/${id}/restore`)).status()).toBe(404);
});

test('the same loan sent twice is added once, also when the next screen is gone', async ({ page }) => {
  await signUp(page);
  const headers = { 'Idempotency-Key': 'e2e-key-0123456789abcdef' };
  const send = () => page.request.post('/api/loans', { data: LOAN, headers });
  const [a, b] = [await send(), await send()];
  expect(await a.json()).toEqual(await b.json());
  expect(await (await page.request.get('/api/loans')).json()).toHaveLength(1);
  const { id } = await a.json();
  await page.request.delete(`/api/loans/${id}`);
  // A new bundle on the server: the screen after saving is not there any more until the page opens anew.
  expect((await page.request.get('/chunk-OLDBUILD.js')).status()).toBe(404);

  await page.goto('/loans/new');
  await page.getByLabel('Nazwa').fill('Mieszkanie');
  await page.getByLabel('Kwota kredytu').fill('300000');
  await page.getByLabel('Data pierwszej raty').fill('2024-01-15');
  await page.getByLabel('Ostatnia rata').fill('2053-12-15');
  await page.getByLabel('Oprocentowanie').fill('7.2');
  await expect(page.getByText('2 036,36 zł')).toBeVisible();
  let lost = 0;
  await page.route(/chunk-.*\.js$/, (r) => (lost++ ? r.continue() : r.fulfill({ status: 404, body: '' })));
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  await expect(page.getByRole('heading', { name: /Dziś do spłaty/ })).toBeVisible();
  expect(lost).toBeGreaterThan(0);
  expect(await (await page.request.get('/api/loans')).json()).toHaveLength(1);
});

test('years under the bars of a long loan never touch @phone', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}?view=schedule`);
  const labels = page.locator('ui-bar-chart .x > span > span');
  for (const width of [390, 800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(labels.first()).toHaveText('2024');
    await expect(labels.last()).toHaveText('2053');
    await expect(async () => {
      const boxes = await labels.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
      expect(boxes.length).toBeGreaterThan(2);
      for (let i = 1; i < boxes.length; i++) expect(boxes[i].left - boxes[i - 1].right).toBeGreaterThan(6);
    }).toPass();
  }
});

test('one loan has no plan, a paid-off one no calculators, and old addresses lead to the new views', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto('/loans');
  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: /^Widoki: / })).toHaveCount(0);
  await page.goto('/loans/plan');
  await expect(page).toHaveURL(new RegExp(`/loans/${id}\\?view=calculators$`));
  await expect(page.getByRole('heading', { name: 'Nadpłacać czy odkładać?' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Zobacz plan spłaty wszystkich' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Nadpłaty i zmiany oprocentowania' })).toHaveCount(0);
  await page.goto(`/loans/${id}?view=overpayments`);
  await expect(page).toHaveURL(/view=calculators$/);

  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByRole('heading', { name: 'Nadpłaty i zmiany oprocentowania' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historia oprocentowania' })).toBeVisible();
  await expect(page.locator('app-overpayment-calculator, app-annex-calculator')).toHaveCount(0);

  const paid = await page.request.post('/api/loans', {
    data: { ...LOAN, name: 'Pralka', amount: 3000, firstDue: '2024-01-15', months: 6 },
  });
  const old = (await paid.json()).id;
  await page.goto(`/loans/${old}?view=overpayments`);
  await expect(page).toHaveURL(/view=terms$/);
  await expect(page.getByRole('navigation', { name: 'Widoki: Pralka' }).getByRole('link')).toHaveText([
    'Przegląd',
    'Harmonogram',
    'Umowa i zmiany',
  ]);
  // A finished loan does not make a second one to plan.
  await page.goto('/loans');
  await expect(page.getByRole('heading', { name: 'Pralka' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: /^Widoki: / })).toHaveCount(0);
});

test('the rest of the form opens for a loan that has some of it, and for a mistake inside @phone', async ({
  page,
}) => {
  await signUp(page);
  const more = page.getByRole('button', { name: 'Więcej szczegółów' });
  const plain = await addLoan(page);
  await page.goto(`/loans/${plain}/edit`);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel('Karencja')).toBeHidden();
  await more.click();
  await page.getByLabel('Karencja').fill('-1');
  await more.click();
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('Karencja')).toBeVisible();
  await expect(page.getByLabel('Karencja')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Karencja').fill('6');
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page).toHaveURL(new RegExp(`/loans/${plain}$`));

  // The amount left stands once, and the contract leaves out what it has not.
  const { status } = await (await page.request.get(`/api/loans/${plain}`)).json();
  const amount = status.balance.toLocaleString('pl-PL', { minimumFractionDigits: 2, useGrouping: 'always' });
  const words = (text: string) => text.replace(/\s/g, ' ');
  await expect
    .poll(async () => words(await page.locator('main').innerText()).split(words(amount)).length - 1)
    .toBe(1);
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByText('Karencja', { exact: true })).toBeVisible();
  await expect(page.getByText('Brak', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Prowizja za nadpłatę')).toHaveCount(0);
  await page.goto(`/loans/${plain}/edit`);
  await expect(more).toHaveAttribute('aria-expanded', 'true');
});

test('orders of paying off that give the same are one row', async ({ page }) => {
  await signUp(page);
  const loan = (name: string, amount: number, rate: number) =>
    page.request.post('/api/loans', {
      data: { name, amount, firstDue: '2026-01-15', months: 60, rate, kind: 'equal' },
    });
  // The dearest one is also the smallest, so both orders begin with it.
  await loan('Pralka', 5_000, 14);
  await loan('Auto', 40_000, 6);
  await page.goto('/loans/plan');
  const table = page.locator('ui-table').last();
  await expect(table.getByRole('columnheader', { name: 'Oszczędność' })).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table).toContainText('Każda kolejność');
  await loan('Remont', 20_000, 16);
  await page.reload();
  await expect(table.locator('tbody tr')).toHaveCount(3);
});
