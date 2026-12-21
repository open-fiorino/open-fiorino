import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, uploadBank } from './helpers';

interface Tx {
  id: number;
  description: string;
  amount: number;
  categoryId: number | null;
  category: string | null;
  categoryBy: string | null;
  transfer: boolean;
  note: string;
  tags: string[];
  splits: { categoryId: number; category: string; amount: number }[];
  duplicate: { id: number; description: string; file: string | null; source: string } | null;
}

const list = async (r: APIRequestContext, query = ''): Promise<{ total: number; items: Tx[] }> =>
  (await r.get(`/api/bank/transactions?${query}`)).json();
const find = async (r: APIRequestContext, description: string): Promise<Tx> =>
  (await list(r)).items.find((t) => t.description === description)!;
const categoryOf = async (r: APIRequestContext, name: string): Promise<number> =>
  (await (await r.get('/api/bank/categories')).json()).find((c: { name: string }) => c.name === name).id;
const patch = (r: APIRequestContext, id: number, data: object) =>
  r.patch(`/api/bank/transactions/${id}`, { data });
const bulk = (r: APIRequestContext, data: object) => r.post('/api/bank/transactions/bulk', { data });

async function start(page: Page, rows: Parameters<typeof mbankFile>[0]) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
  return page.request;
}

test('a split must add up to the amount and envelopes count each part in its own category', async ({
  page,
}) => {
  const r = await start(page, [
    ['2026-12-10', 'Magazyn Przykład', '', -300],
    ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 5000],
  ]);
  const food = await categoryOf(r, 'Jedzenie i zakupy');
  const clothes = await categoryOf(r, 'Ubrania');
  const envelope = (name: string, categoryId: number) =>
    r.post('/api/envelopes', {
      data: { month: '2026-12', name, group: 'daily', plan: 500, categoryIds: [categoryId] },
    });
  expect((await envelope('Jedzenie', food)).ok()).toBe(true);
  expect((await envelope('Ubrania', clothes)).ok()).toBe(true);
  const spent = async () =>
    Object.fromEntries(
      (await (await r.get('/api/envelopes?month=2026-12')).json()).envelopes.map(
        (e: { name: string; spent: number }) => [e.name, e.spent],
      ),
    );
  const tx = await find(r, 'Magazyn Przykład');
  expect(tx).toMatchObject({ categoryId: null, splits: [], note: '', tags: [], duplicate: null });

  const wrong: [parts: { categoryId: number; amount: number }[], message: string][] = [
    [
      [
        { categoryId: food, amount: -200 },
        { categoryId: clothes, amount: -50 },
      ],
      'Części są mniejsze od kwoty transakcji o 50,00 zł.',
    ],
    [
      [
        { categoryId: food, amount: -250 },
        { categoryId: clothes, amount: -100 },
      ],
      'Części są większe od kwoty transakcji o 50,00 zł.',
    ],
    [
      [
        { categoryId: food, amount: -400 },
        { categoryId: clothes, amount: 100 },
      ],
      'Każda część wydatku to kwota mniejsza od zera.',
    ],
    [[{ categoryId: food, amount: -300 }], 'Podział ma co najmniej dwie części.'],
  ];
  for (const [split, message] of wrong) {
    const refused = await patch(r, tx.id, { split });
    expect(refused.status(), message).toBe(400);
    expect((await refused.json()).message).toBe(message);
  }
  expect((await find(r, 'Magazyn Przykład')).splits).toEqual([]);
  expect(await spent()).toEqual({ Jedzenie: 0, Ubrania: 0 });

  const split = [
    { categoryId: food, amount: -200.5 },
    { categoryId: clothes, amount: -99.5 },
  ];
  expect((await patch(r, tx.id, { split })).status()).toBe(200);
  expect(await find(r, 'Magazyn Przykład')).toMatchObject({
    categoryId: null,
    splits: [
      { categoryId: food, category: 'Jedzenie i zakupy', amount: -200.5 },
      { categoryId: clothes, category: 'Ubrania', amount: -99.5 },
    ],
  });
  expect(await spent()).toEqual({ Jedzenie: 200.5, Ubrania: 99.5 });
  expect((await list(r, `category=${clothes}`)).items.map((t) => t.description)).toEqual([
    'Magazyn Przykład',
  ]);
  expect((await list(r, 'uncategorized=true')).total).toBe(0);
  expect((await (await r.get('/api/bank/transactions/totals')).json()).expenses).toBe(300);

  expect((await patch(r, tx.id, { split: null })).status()).toBe(200);
  expect(await find(r, 'Magazyn Przykład')).toMatchObject({ categoryId: null, splits: [] });
  expect(await spent()).toEqual({ Jedzenie: 0, Ubrania: 0 });
  expect((await list(r, `category=${clothes}`)).total).toBe(0);

  expect((await patch(r, tx.id, { split })).status()).toBe(200);
  expect((await patch(r, tx.id, { categoryId: food })).status()).toBe(200);
  expect(await find(r, 'Magazyn Przykład')).toMatchObject({ categoryId: food, splits: [] });
  expect(await spent()).toEqual({ Jedzenie: 300, Ubrania: 0 });
});

test('a new upload of the same statement keeps the split, tags and note and skips a deleted row', async ({
  page,
}) => {
  const rows: Parameters<typeof mbankFile>[0] = [
    ['2026-12-12', 'Sklep Przykład', '', -120],
    ['2026-12-08', 'Pracownia Róża', '', -45],
    ['2026-12-03', 'Opłata za kartę', '', -7],
  ];
  const r = await start(page, rows);
  const food = await categoryOf(r, 'Jedzenie i zakupy');
  const home = await categoryOf(r, 'Mieszkanie i rachunki');
  const shop = await find(r, 'Sklep Przykład');
  const flowers = await find(r, 'Pracownia Róża');
  const fee = await find(r, 'Opłata za kartę');
  const split = [
    { categoryId: food, amount: -100 },
    { categoryId: home, amount: -20 },
  ];
  expect((await patch(r, shop.id, { split })).ok()).toBe(true);
  const noted = await patch(r, flowers.id, { note: '  Dla mamy  ', tags: ['Prezent', 'prezent', ' Mama '] });
  expect(noted.ok()).toBe(true);
  expect((await r.delete(`/api/bank/transactions/${fee.id}`)).status()).toBe(204);

  const preview = await (await r.post('/api/bank/preview', { multipart: { file: mbankFile(rows) } })).json();
  expect(preview).toMatchObject({ count: 3, duplicates: 3 });
  const again = await (await uploadBank(r, mbankFile(rows))).json();
  expect(again).toMatchObject({ rowsNew: 0, rowsDup: 3 });

  const after = await list(r);
  expect(after.items.map((t) => t.description)).toEqual(['Sklep Przykład', 'Pracownia Róża']);
  expect(after.items[0].splits.map((s) => [s.categoryId, s.amount])).toEqual([
    [food, -100],
    [home, -20],
  ]);
  expect(after.items[1]).toMatchObject({ note: 'Dla mamy', tags: ['Prezent', 'Mama'] });
  expect((await (await r.get('/api/bank/tags')).json()).sort()).toEqual(['Mama', 'Prezent']);
  expect((await list(r, 'q=mamy')).items.map((t) => t.id)).toEqual([flowers.id]);
  expect((await list(r, 'q=prezent')).items.map((t) => t.id)).toEqual([flowers.id]);

  const more = await (
    await uploadBank(r, mbankFile([['2026-12-15', 'Apteka Przykład', '', -30], ...rows], undefined, 'b.csv'))
  ).json();
  expect(more).toMatchObject({ rowsNew: 1, rowsDup: 3 });
  expect((await list(r)).total).toBe(3);

  expect((await patch(r, flowers.id, { note: '', tags: [] })).ok()).toBe(true);
  expect(await find(r, 'Pracownia Róża')).toMatchObject({ note: '', tags: [] });
  expect(await (await r.get('/api/bank/tags')).json()).toEqual([]);
});

test('the same payment in two statements is flagged until dismissed or deleted', async ({ page }) => {
  const r = await start(page, [
    ['2026-12-10', 'Przelew do Oli', '', -50],
    ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
    ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ]);
  expect((await list(r)).items.every((t) => t.duplicate === null)).toBe(true);

  const second = await uploadBank(
    r,
    mbankFile([['2026-12-10', 'PRZELEW DO OLI REF 77', '', -50]], undefined, 'drugi.csv'),
  );
  expect((await second.json()).rowsNew).toBe(1);
  const first = await find(r, 'Przelew do Oli');
  const copy = await find(r, 'PRZELEW DO OLI REF 77');
  expect(first.duplicate).toBeNull();
  expect(copy.duplicate).toEqual({
    id: first.id,
    description: 'Przelew do Oli',
    file: 'mbank.csv',
    source: 'file',
  });

  expect((await patch(r, copy.id, { notDuplicate: true })).ok()).toBe(true);
  expect((await find(r, 'PRZELEW DO OLI REF 77')).duplicate).toBeNull();

  await uploadBank(r, mbankFile([['2026-12-10', 'Przelew Ola zwrot', '', -50]], undefined, 'trzeci.csv'));
  const third = await find(r, 'Przelew Ola zwrot');
  expect(third.duplicate).toMatchObject({ id: first.id, file: 'mbank.csv' });

  expect((await r.delete(`/api/bank/transactions/${first.id}`)).status()).toBe(204);
  expect((await find(r, 'Przelew Ola zwrot')).duplicate).toMatchObject({
    id: copy.id,
    description: 'PRZELEW DO OLI REF 77',
    file: 'drugi.csv',
  });
  expect((await r.delete(`/api/bank/transactions/${third.id}`)).status()).toBe(204);
  expect((await list(r)).items.filter((t) => t.duplicate)).toEqual([]);
  expect(
    (
      await (
        await uploadBank(
          r,
          mbankFile([['2026-12-10', 'Przelew Ola zwrot', '', -50]], undefined, 'trzeci.csv'),
        )
      ).json()
    ).rowsNew,
  ).toBe(0);
  expect((await list(r)).total).toBe(3);
});

test('a possible duplicate stays out of every sum until decided and the screens say so @phone', async ({
  page,
}) => {
  const r = await start(page, [
    ['2026-12-10', 'Restauracja Przykład', '', -80],
    ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 5000],
  ]);
  await uploadBank(
    r,
    mbankFile([['2026-12-10', 'RESTAURACJA PRZYKLAD 12', '', -80]], undefined, 'drugi.csv'),
  );
  const copy = await find(r, 'RESTAURACJA PRZYKLAD 12');
  expect(copy.duplicate).not.toBeNull();

  const totals = async () =>
    (await r.get('/api/bank/transactions/totals?from=2026-12-01&to=2026-12-31')).json();
  const envelopes = async () => (await r.get('/api/envelopes?month=2026-12')).json();
  const report = async () => (await r.get('/api/reports/2026?day=2026-12-22')).json();
  expect(await totals()).toMatchObject({ expenses: 80, income: 5000, count: 3, duplicates: 1 });
  expect(await envelopes()).toMatchObject({ unassigned: { amount: 80 }, duplicates: 1 });
  const before = await report();
  expect(before.flow.months.find((m: { month: string }) => m.month === '2026-12').expenses).toBe(80);
  expect(before.skipped.duplicates).toBe(1);

  await page.goto('/transactions?from=2026-12-01&to=2026-12-31');
  await expect(page.getByText('Sumy pomijają możliwe duplikaty (1)')).toBeVisible();
  await expect(page.locator('ui-stat', { hasText: 'Wydatki' })).toContainText('−80,00 zł');
  const food = await categoryOf(r, 'Jedzenie i zakupy');
  await r.post('/api/envelopes', {
    data: { month: '2026-12', name: 'Jedzenie', group: 'daily', plan: 500, categoryIds: [food] },
  });
  await page.goto('/envelopes?month=2026-12');
  await expect(page.getByText('Sumy pomijają możliwe duplikaty (1)')).toBeVisible();

  expect((await patch(r, copy.id, { notDuplicate: true })).ok()).toBe(true);
  expect(await totals()).toMatchObject({ expenses: 160, duplicates: 0 });
  expect(await envelopes()).toMatchObject({ unassigned: { amount: 160 }, duplicates: 0 });
  expect((await report()).skipped.duplicates).toBe(0);
});

test('a possible duplicate is kept as a payment of its own or removed in the panel @phone', async ({
  page,
}) => {
  const r = await start(page, [
    ['2026-12-10', 'Restauracja Przykład', '', -80],
    ['2026-12-08', 'Kino Przykład', '', -64],
  ]);
  const second = mbankFile(
    [
      ['2026-12-10', 'RESTAURACJA PRZYKLAD 12', '', -80],
      ['2026-12-08', 'KINO PRZYKLAD 7', '', -64],
    ],
    undefined,
    'drugi.csv',
  );
  expect((await uploadBank(r, second)).ok()).toBe(true);
  await page.goto('/transactions?from=2026-12-01&to=2026-12-31');
  const panel = page.getByRole('dialog', { name: 'Transakcja' });

  await page.getByRole('button', { name: 'Szczegóły: RESTAURACJA PRZYKLAD 12' }).click();
  await panel.getByRole('button', { name: 'To osobna transakcja' }).click();
  await expect(page.getByText('Zapisane. To osobna transakcja.')).toBeVisible();
  expect((await find(r, 'RESTAURACJA PRZYKLAD 12')).duplicate).toBeNull();

  await page.getByRole('button', { name: 'Szczegóły: KINO PRZYKLAD 7' }).click();
  await panel.getByRole('button', { name: 'Usuń duplikat' }).click();
  await expect(page.getByText('Duplikat usunięty.')).toBeVisible();
  expect((await list(r)).items.map((t) => t.description).sort()).toEqual([
    'Kino Przykład',
    'RESTAURACJA PRZYKLAD 12',
    'Restauracja Przykład',
  ]);
});

test('a split gets a third part with the rest, loses one and is taken back in the panel', async ({
  page,
}) => {
  const r = await start(page, [['2026-12-10', 'Magazyn Przykład', '', -300]]);
  await page.goto('/transactions?from=2026-12-01&to=2026-12-31');
  const panel = page.getByRole('dialog', { name: 'Transakcja' });
  const open = () => page.getByRole('button', { name: 'Szczegóły: Magazyn Przykład' }).click();
  await open();
  await panel.getByRole('button', { name: 'Podziel' }).click();
  await panel.getByLabel('Kategoria części 1').selectOption({ label: 'Jedzenie i zakupy' });
  await panel.getByLabel('Kwota części 1').fill('200');
  await panel.getByLabel('Kategoria części 2').selectOption({ label: 'Dzieci' });
  await panel.getByLabel('Kwota części 2').fill('60');
  await panel.getByRole('button', { name: 'Dodaj część' }).click();
  await expect(panel.getByLabel('Kwota części 3')).toHaveValue('40');
  await panel.getByRole('button', { name: 'Usuń część 2' }).click();
  await expect(panel.getByText(/Zostało do podziału: 60,00\szł/)).toBeVisible();
  await panel.getByLabel('Kategoria części 2').selectOption({ label: 'Ubrania' });
  await panel.getByLabel('Kwota części 2').fill('100');
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel).toBeHidden();
  expect((await find(r, 'Magazyn Przykład')).splits.map((s) => [s.category, s.amount])).toEqual([
    ['Jedzenie i zakupy', -200],
    ['Ubrania', -100],
  ]);

  await open();
  await panel.getByRole('button', { name: 'Cofnij podział' }).click();
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel).toBeHidden();
  expect((await find(r, 'Magazyn Przykład')).splits).toEqual([]);
});

test('categories proposed from history are taken at once and can be taken back', async ({ page }) => {
  const r = await start(page, [
    ['2026-11-20', 'Pracownia Róża', '', -40],
    ['2026-11-10', 'Pralnia Przykład', '', -25],
  ]);
  const gifts = await categoryOf(r, 'Prezenty');
  const home = await categoryOf(r, 'Mieszkanie i rachunki');
  // Uploaded before anything was chosen, so nothing was learned for them.
  await uploadBank(
    r,
    mbankFile(
      [
        ['2026-12-20', 'Pracownia Róża', '', -60],
        ['2026-12-15', 'Pralnia Przykład', '', -30],
        ['2026-12-12', 'Warsztat Przykład', '', -200],
      ],
      undefined,
      'grudzien.csv',
    ),
  );
  const older = async (description: string) =>
    (await list(r, 'to=2026-11-30')).items.find((t) => t.description === description)!;
  expect((await patch(r, (await older('Pracownia Róża')).id, { categoryId: gifts })).ok()).toBe(true);
  expect((await patch(r, (await older('Pralnia Przykład')).id, { categoryId: home })).ok()).toBe(true);
  const proposals = await (await r.get('/api/bank/transactions/proposals')).json();
  expect(proposals.count).toBe(3);
  expect(proposals.amount).toBe(-290);
  expect(
    proposals.items.map((p: Tx & { date: string }) => [p.description, p.date, p.categoryId, p.category]),
  ).toEqual([
    ['Pracownia Róża', '2026-12-20', gifts, 'Prezenty'],
    ['Pralnia Przykład', '2026-12-15', home, 'Mieszkanie i rachunki'],
    ['Warsztat Przykład', '2026-12-12', null, null],
  ]);

  const chosen = proposals.items
    .filter((p: Tx) => p.categoryId)
    .map((p: Tx) => ({ id: p.id, categoryId: p.categoryId }));
  const assigned = await r.post('/api/bank/transactions/assign', { data: { items: chosen } });
  expect(assigned.ok()).toBe(true);
  expect(await assigned.json()).toEqual({ changed: 2 });
  const december = (await list(r, 'from=2026-12-01')).items;
  expect(december.map((t) => [t.description, t.categoryId, t.categoryBy])).toEqual([
    ['Pracownia Róża', gifts, 'user'],
    ['Pralnia Przykład', home, 'user'],
    ['Warsztat Przykład', null, null],
  ]);
  expect((await (await r.get('/api/bank/transactions/proposals')).json()).count).toBe(1);

  const back = chosen.map((c: { id: number }) => ({ id: c.id, categoryId: null }));
  const undone = await r.post('/api/bank/transactions/assign', { data: { items: back } });
  expect(await undone.json()).toEqual({ changed: 2 });
  expect((await list(r, 'from=2026-12-01&uncategorized=true')).total).toBe(3);
  expect((await (await r.get('/api/bank/transactions/proposals')).json()).count).toBe(3);

  const missing = await r.post('/api/bank/transactions/assign', {
    data: { items: [...chosen, { id: 999999999, categoryId: gifts }] },
  });
  expect(missing.status()).toBe(404);
  expect((await list(r, 'from=2026-12-01&uncategorized=true')).total).toBe(3);
  expect((await r.post('/api/bank/transactions/assign', { data: { items: [] } })).status()).toBe(400);
});

test('many transactions at once: tag, own transfer, category and delete', async ({ page }) => {
  const r = await start(page, [
    ['2026-12-14', 'Hotel Przykład', '', -800],
    ['2026-12-13', 'Restauracja Przykład', '', -150],
    ['2026-12-12', 'Muzeum Przykład', '', -40],
    ['2026-12-11', 'Przelew na oszczędności', '', -1000],
    ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 5000],
  ]);
  const id = async (description: string) => (await find(r, description)).id;
  const trip = [await id('Hotel Przykład'), await id('Restauracja Przykład'), await id('Muzeum Przykład')];
  const saving = await id('Przelew na oszczędności');

  const tagged = await bulk(r, { ids: trip, tag: ' Wakacje ' });
  expect(tagged.status()).toBe(201);
  expect(await tagged.json()).toEqual({ changed: 3 });
  expect(await (await bulk(r, { ids: [trip[0], saving], tag: 'WAKACJE' })).json()).toEqual({ changed: 1 });
  expect((await (await r.get('/api/bank/tags')).json()).sort()).toEqual(['WAKACJE', 'Wakacje']);
  expect((await find(r, 'Przelew na oszczędności')).tags).toEqual(['WAKACJE']);
  expect((await list(r, 'tag=Wakacje')).items.map((t) => t.id)).toEqual(trip);
  expect((await list(r, 'tag=WAKACJE')).items.map((t) => t.id)).toEqual([saving]);
  expect((await list(r, 'tag=Narty')).total).toBe(0);
  expect((await list(r, 'q=wakacje')).total).toBe(4);
  expect((await patch(r, saving, { tags: [] })).ok()).toBe(true);

  const totals = async () => (await r.get('/api/bank/transactions/totals')).json();
  expect(await totals()).toMatchObject({ expenses: 1990, transfers: 0 });
  expect(await (await bulk(r, { ids: [saving], transfer: true })).json()).toEqual({ changed: 1 });
  expect(await totals()).toMatchObject({ expenses: 990, transfers: 1 });
  expect((await find(r, 'Przelew na oszczędności')).transfer).toBe(true);

  const fun = await categoryOf(r, 'Rozrywka');
  expect(await (await bulk(r, { ids: trip, categoryId: fun })).json()).toEqual({ changed: 3 });
  expect((await list(r, `category=${fun}`)).items.map((t) => t.id)).toEqual(trip);
  expect(await (await bulk(r, { ids: [trip[2]], categoryId: null })).json()).toEqual({ changed: 1 });
  expect((await list(r, `category=${fun}`)).total).toBe(2);

  const before = await list(r);
  for (const wrong of [
    { ids: [...trip, 999999999], tag: 'x' },
    { ids: [999999999], remove: true },
    { ids: trip, categoryId: 999999999 },
  ]) {
    expect((await bulk(r, wrong)).status(), JSON.stringify(wrong)).toBe(404);
  }
  expect(await list(r)).toEqual(before);
  for (const wrong of [
    { ids: [], tag: 'x' },
    { ids: trip },
    { ids: trip, tag: '' },
    { ids: trip, remove: false },
  ]) {
    expect((await bulk(r, wrong)).status(), JSON.stringify(wrong)).toBe(400);
  }

  expect(await (await bulk(r, { ids: trip.slice(0, 2), remove: true })).json()).toEqual({ changed: 2 });
  expect((await list(r)).items.map((t) => t.description)).toEqual([
    'Muzeum Przykład',
    'Przelew na oszczędności',
    'Wynagrodzenie',
  ]);
  expect((await list(r, 'tag=Wakacje')).total).toBe(1);
  expect(await totals()).toMatchObject({ expenses: 40, transfers: 1 });
});
