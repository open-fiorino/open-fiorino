import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { shiftMonth } from '../apps/api/src/common/dates';
import { apiToken, joinHousehold, mbankFile, mcp, setLevel, signUp, sql, uploadBank } from './helpers';

/** Envelopes, payments and jars through the API; the screens have tests of their own. */

const NOW = new Date().toISOString().slice(0, 7);
const LAST = shiftMonth(NOW, -1);
const NEXT = shiftMonth(NOW, 1);
type Rows = Parameters<typeof mbankFile>[0];

const get = async (r: APIRequestContext, path: string) => {
  const answer = await r.get(`/api/${path}`);
  expect(answer.status(), path).toBe(200);
  return answer.json();
};
const month = (r: APIRequestContext, m = NOW) => get(r, `envelopes?month=${m}`);
const ok = async (answer: Promise<import('@playwright/test').APIResponse>) => {
  const a = await answer;
  expect(a.ok(), await a.text()).toBe(true);
  return a.status() === 204 ? null : a.json();
};
const envelope = (r: APIRequestContext, name: string, amount: number, more: object = {}) =>
  ok(r.post('/api/envelopes', { data: { month: NOW, name, amount, ...more } })).then((e) => e.id as number);
const jar = (r: APIRequestContext, name: string, more: object = {}) =>
  ok(r.post('/api/savings/jars', { data: { name, ...more } })).then((j) => j.id as number);
const upload = async (r: APIRequestContext, rows: Rows, account?: string, name?: string) =>
  expect((await uploadBank(r, mbankFile(rows, account, name))).ok()).toBe(true);
const named = (m: { envelopes: { name: string }[] }, name: string) =>
  m.envelopes.find((e) => e.name === name) as {
    id: number;
    amount: number;
    left: number;
    carried: number;
    spent: number;
  };
const person = async (browser: Browser): Promise<Page> => {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  return page;
};
/** As if the home had started months ago. */
const startedIn = async (r: APIRequestContext, m: string) =>
  sql('UPDATE households SET plan_from = $1::date WHERE id = $2', [
    `${m}-01`,
    (await get(r, 'auth/me')).householdId,
  ]);

test('a new home starts from ready envelopes in their colours, and companies go straight into them', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const { items, known } = await get(r, `envelopes/start?month=${NOW}`);
  expect(known).toBe(false);
  expect(items.map((e: { name: string; color: number }) => [e.name, e.color])).toEqual([
    ['Jedzenie', 1],
    ['Na mieście', 2],
    ['Transport', 3],
    ['Zakupy', 4],
    ['Zdrowie', 5],
    ['Rozrywka i podróże', 6],
    ['Dzieci i zwierzęta', 7],
  ]);
  expect(items[0].examples).toEqual(['Biedronka', 'Lidl', 'Żabka']);
  expect((await month(r)).started).toBe(false);
  await ok(
    r.post('/api/envelopes/start', {
      data: {
        month: NOW,
        items: [
          { key: 'food', amount: 1900 },
          { key: 'transport', amount: 700 },
        ],
      },
    }),
  );
  await upload(r, [
    [`${NOW}-01`, 'BIEDRONKA 12', '', -100],
    [`${NOW}-01`, 'ORLEN 7', '', -50],
    [`${NOW}-01`, 'SMYK 3', '', -30],
    [`${NOW}-01`, 'NETFLIX.COM', '', -43],
  ]);
  const m = await month(r);
  expect(m.started).toBe(true);
  expect(
    m.envelopes.map((e: { name: string; spent: number; left: number }) => [e.name, e.spent, e.left]),
  ).toEqual([
    ['Jedzenie', 100, 1800],
    ['Transport', 50, 650],
  ]);
  // A skipped envelope is not made, so its shop is in none; a subscription belongs to payments.
  expect(m.unassigned).toEqual({ amount: 30, count: 1 });
  expect(m.fixed).toMatchObject({ amount: 43, other: { amount: 43, count: 1 }, items: [] });
});

test('one name for an envelope and its category; names taken and unknown ids are refused', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const id = await envelope(r, 'Ogród', 100);
  const garden = (await get(r, 'bank/categories')).find((c: { name: string }) => c.name === 'Ogród');
  await ok(
    r.patch(`/api/envelopes/${id}`, { data: { name: 'Działka', color: 6, icon: 'home', keep: true } }),
  );
  expect((await get(r, 'bank/categories')).find((c: { id: number }) => c.id === garden.id).name).toBe(
    'Działka',
  );
  await ok(r.patch(`/api/envelopes/categories/${garden.id}`, { data: { name: 'Ogród i dom' } }));
  expect(named(await month(r), 'Ogród i dom')).toMatchObject({ id, color: 6, icon: 'home', keep: true });

  // The first free colour, in the order of the list.
  await envelope(r, 'Prezenty', 10);
  expect((await month(r)).envelopes.map((e: { color: number }) => e.color)).toEqual([6, 1]);
  const taken = await r.post('/api/envelopes', { data: { month: NOW, name: 'Prezenty' } });
  expect(taken.status()).toBe(400);
  expect((await taken.json()).fields.name).toBe('Ta nazwa jest zajęta');
  expect((await r.patch(`/api/envelopes/${id}`, { data: { name: 'Prezenty' } })).status()).toBe(400);
  expect(
    (await r.patch(`/api/envelopes/categories/${garden.id}`, { data: { name: 'Transport' } })).status(),
  ).toBe(400);
  expect((await r.patch('/api/envelopes/categories/999999999', { data: { name: 'X' } })).status()).toBe(404);
  // Without its envelope the category stays.
  await ok(r.delete(`/api/envelopes/${id}`));
  expect((await get(r, 'bank/categories')).some((c: { id: number }) => c.id === garden.id)).toBe(true);
});

test('money to distribute, amounts that go on, and one month apart', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 10_000],
    [`${NOW}-01`, 'LIDL', '', -500],
  ]);
  const food = await envelope(r, 'Jedzenie', 2000);
  const trips = await jar(r, 'Wakacje', { target: 6000, monthly: 500, initial: 1000 });
  let m = await month(r);
  expect(m.money).toEqual({
    income: 10_000,
    usualIncome: false,
    passed: 0,
    spent: 500,
    balance: 9500,
    pool: 7500,
  });
  expect(m.jars[0]).toMatchObject({ name: 'Wakacje', monthly: 500, saved: 1500 });

  // The next month begins with the same amounts, without a click, and with what was left to distribute.
  m = await month(r, NEXT);
  expect(named(m, 'Jedzenie').amount).toBe(2000);
  expect(m.jars[0].saved).toBe(2000);
  expect(m.money).toMatchObject({ passed: 7500, spent: 0 });

  const set = (data: object) => ok(r.put('/api/envelopes/amounts', { data }));
  await set({
    month: NOW,
    following: false,
    envelopes: [{ id: food, amount: 2500 }],
    jars: [{ id: trips, amount: 0 }],
  });
  expect(named(await month(r), 'Jedzenie').amount).toBe(2500);
  m = await month(r, NEXT);
  expect([named(m, 'Jedzenie').amount, m.jars[0].monthly]).toEqual([2000, 500]);
  // Next month set now leaves this one as it is; "also the following ones" changes it.
  await set({ month: NEXT, following: true, envelopes: [{ id: food, amount: 1000 }] });
  expect(named(await month(r), 'Jedzenie').amount).toBe(2500);
  await set({ month: NOW, following: true, envelopes: [{ id: food, amount: 1700 }] });
  expect(named(await month(r, NEXT), 'Jedzenie').amount).toBe(1700);

  // Giving more than there is is allowed and shown.
  await set({ month: NOW, following: true, envelopes: [{ id: food, amount: 12_000 }] });
  expect((await month(r)).money.pool).toBe(-2000);
  const bad = await r.put('/api/envelopes/amounts', {
    data: { month: NOW, following: true, envelopes: [{ id: 999999999, amount: 1 }] },
  });
  expect(bad.status()).toBe(404);
});

test('a month to come counts usual income; what is left goes back or stays, what is overspent is gone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 5000],
    [`${LAST}-10`, 'Wynagrodzenie', 'Firma Przykład', 4000],
    [`${LAST}-10`, 'LIDL', '', -900],
    [`${LAST}-10`, 'APTEKA', '', -20],
    [`${LAST}-10`, 'KFC', '', -150],
    [`${LAST}-10`, 'Nieznany sklep', '', -70],
  ]);
  const ids = {
    food: await envelope(r, 'Jedzenie', 1000),
    health: await envelope(r, 'Zdrowie', 100, { icon: 'health' }),
    out: await envelope(r, 'Na mieście', 100),
  };
  await ok(r.patch(`/api/envelopes/${ids.health}`, { data: { keep: true } }));
  await startedIn(r, LAST);
  await sql('UPDATE envelope_plans SET month = $1::date WHERE envelope_id = ANY($2::bigint[])', [
    `${LAST}-01`,
    Object.values(ids),
  ]);
  const before = await month(r, LAST);
  expect(before.money).toMatchObject({ income: 4000, passed: 0, pool: 2800 });
  const now = await month(r);
  // 2800 undistributed + 100 left in food − 50 over in eating out − 70 in no envelope
  expect(now.money).toMatchObject({ passed: 2780, income: 5000, pool: 2780 + 5000 - 1200 });
  expect(named(now, 'Zdrowie')).toMatchObject({ carried: 80, left: 180 });
  const next = await month(r, NEXT);
  expect(next.money).toMatchObject({ income: 4000, usualIncome: true });
});

test('money moves between envelopes, jars and what is to distribute, and back', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 3000],
    [`${NOW}-01`, 'KFC', '', -150],
  ]);
  const [out, food] = [await envelope(r, 'Na mieście', 100), await envelope(r, 'Jedzenie', 1000)];
  const rainy = await jar(r, 'Poduszka', { initial: 200 });
  const move = (from: object, to: object, amount: number) =>
    r.post('/api/envelopes/moves', { data: { month: NOW, from, to, amount } });
  const total = (m: { money: { pool: number }; envelopes: { left: number }[]; jars: { saved: number }[] }) =>
    m.money.pool + m.envelopes.reduce((s, e) => s + e.left, 0) + m.jars.reduce((s, j) => s + j.saved, 0);
  const sum = total(await month(r));

  const first = await ok(move({ envelope: food }, { envelope: out }, 50));
  expect(first).toMatchObject({ from: 950, to: 0 });
  const second = await ok(move({ jar: rainy }, {}, 120.5));
  expect(second).toMatchObject({ from: 79.5 });
  let m = await month(r);
  expect(named(m, 'Na mieście')).toMatchObject({ amount: 150, left: 0 });
  expect([m.money.pool, m.jars[0].saved]).toEqual([2020.5, 79.5]);
  expect(total(m)).toBeCloseTo(sum, 2);
  // The next month knows nothing of it.
  expect(named(await month(r, NEXT), 'Jedzenie').amount).toBe(1000);

  const much = await move({ jar: rainy }, { envelope: out }, 79.51);
  expect(much.status()).toBe(400);
  expect((await much.json()).message).toBe('Zostało tu tylko 79,50 zł.');
  expect((await move({ envelope: out }, {}, 1)).status()).toBe(400);
  expect((await move({}, {}, 1)).status()).toBe(400);
  expect((await move({ envelope: 999999999 }, {}, 1)).status()).toBe(404);

  await ok(r.delete(`/api/envelopes/moves/${second.id}`));
  expect((await month(r)).jars[0].saved).toBe(200);
  // Something moved again on one of its sides: too late, and nothing changes.
  await ok(move({ envelope: food }, {}, 10));
  expect((await r.delete(`/api/envelopes/moves/${first.id}`)).status()).toBe(409);
  m = await month(r);
  expect([named(m, 'Na mieście').left, named(m, 'Jedzenie').left]).toEqual([0, 940]);
  expect((await r.delete('/api/envelopes/moves/999999999')).status()).toBe(404);
});

test('payments set aside the usual amount, then the real one, and count once', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [[`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 5000]]);
  await envelope(r, 'Zakupy', 500);
  const bill = async (name: string, amount: number, varies: boolean) =>
    (
      await ok(
        r.post('/api/bills', {
          data: { name, amount, cycle: 'monthly', anchor: `${NOW}-01`, varies, pattern: name },
        }),
      )
    ).id as number;
  const school = await bill('Przedszkole Bajka', 800, true);
  await bill('Allegro abonament', 50, false);
  let m = await month(r);
  expect(m.money.pool).toBe(5000 - 500 - 850);
  expect(m.fixed).toMatchObject({ amount: 850, estimated: true, due: { amount: 850, count: 2 } });

  // The real amount typed before the statement, then the charge in its place.
  await ok(r.put(`/api/bills/${school}/actual`, { data: { month: NOW, amount: 900 } }));
  m = await month(r);
  expect([m.money.pool, m.fixed.estimated]).toEqual([5000 - 500 - 950, false]);
  const spentBefore = m.money.spent;
  await upload(
    r,
    [
      [`${NOW}-02`, 'PRZEDSZKOLE BAJKA', '', -1720],
      [`${NOW}-02`, 'ALLEGRO ABONAMENT', '', -50],
      [`${NOW}-02`, 'ALLEGRO', '', -30],
    ],
    undefined,
    'b.csv',
  );
  m = await month(r);
  // Twice the usual amount is still this payment, and none of them counts in an envelope.
  expect(m.fixed).toMatchObject({ amount: 1770, estimated: false, due: { count: 0 } });
  expect(m.fixed.items[1]).toMatchObject({
    name: 'Przedszkole Bajka',
    amount: 1720,
    usual: 800,
    saved: -920,
    paid: true,
  });
  expect(named(m, 'Zakupy').spent).toBe(30);
  expect(m.money.spent - spentBefore).toBe(1800);
  // The next month waits for the usual amount again.
  expect((await month(r, NEXT)).fixed).toMatchObject({ amount: 850, estimated: true });

  await ok(r.patch(`/api/bills/${school}`, { data: { varies: false, amount: 1720 } }));
  expect((await month(r, NEXT)).fixed.amount).toBe(1770);
  expect((await r.patch('/api/bills/999999999', { data: { amount: 1 } })).status()).toBe(404);
  expect((await r.put(`/api/bills/${school}/actual`, { data: { month: NOW, amount: 0 } })).status()).toBe(
    400,
  );
  await ok(r.put(`/api/bills/${school}/actual`, { data: { month: NOW, amount: null } }));
});

test('a payment due every quarter counts only in its month; its difference goes back to distribute', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [[`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 1000]]);
  await envelope(r, 'Jedzenie', 0);
  await ok(
    r.post('/api/bills', {
      data: {
        name: 'Prąd',
        amount: 800,
        cycle: 'quarterly',
        anchor: `${NOW}-05`,
        varies: true,
        pattern: 'prad',
      },
    }),
  );
  expect((await month(r)).money.pool).toBe(200);
  expect((await month(r, NEXT)).fixed.amount).toBe(0);
  await upload(r, [[`${NOW}-06`, 'OPLATA ZA PRAD', '', -720]], undefined, 'b.csv');
  expect((await month(r)).money.pool).toBe(280);
});

/** A home from before an envelope was one category. */
async function earlier(r: APIRequestContext) {
  await get(r, 'bank/categories');
  const { householdId } = await get(r, 'auth/me');
  await sql('DELETE FROM categories WHERE household_id = $1', [householdId]);
  const rows: [string, string][] = [
    ['food', 'Jedzenie i zakupy'],
    ['eatingOut', 'Restauracje'],
    ['transport', 'Transport'],
    ['home', 'Mieszkanie i rachunki'],
    ['health', 'Zdrowie'],
    ['fun', 'Rozrywka'],
    ['subscriptions', 'Subskrypcje'],
    ['clothes', 'Ubrania'],
    ['children', 'Dzieci'],
    ['gifts', 'Prezenty'],
    ['income', 'Wynagrodzenie'],
    ['other', 'Inne'],
  ];
  await sql(
    'INSERT INTO categories (household_id, key, name) SELECT $1, k, n FROM unnest($2::text[], $3::text[]) AS x(k, n)',
    [householdId, rows.map((x) => x[0]), rows.map((x) => x[1])],
  );
  return householdId as number;
}

test('an earlier home joins categories only when it agrees, no sum changes, and all of it can be undone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const home = await earlier(r);
  await upload(r, [
    [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 9000],
    [`${NOW}-01`, 'LIDL', '', -100],
    [`${NOW}-01`, 'KFC', '', -40],
    [`${NOW}-01`, 'ZARA', '', -200],
    [`${NOW}-01`, 'ALLEGRO', '', -60],
    [`${NOW}-01`, 'NETFLIX.COM', '', -43],
    [`${NOW}-01`, 'TAURON', '', -300],
  ]);
  const by = async () =>
    Object.fromEntries(
      (await get(r, 'bank/transactions?pageSize=50')).items.map(
        (t: { description: string; category: string }) => [t.description, t.category],
      ),
    );
  const first = await by();
  expect(first).toMatchObject({ ZARA: 'Ubrania', ALLEGRO: 'Inne', 'NETFLIX.COM': 'Subskrypcje' });

  // Two categories in one envelope, and an envelope of clothes.
  const food = await envelope(r, 'Restauracje', 500);
  const cat = async (name: string) =>
    (await get(r, 'bank/categories')).find((c: { name: string }) => c.name === name).id as number;
  await sql(`UPDATE envelopes SET name = 'Jedzenie' WHERE id = $1`, [food]);
  await sql('INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)', [
    await cat('Jedzenie i zakupy'),
    food,
  ]);
  await envelope(r, 'Ubrania', 290);
  await ok(
    r.patch(`/api/bank/transactions/${(await get(r, 'bank/transactions?q=zara')).items[0].id}`, {
      data: { categoryId: await cat('Ubrania'), rule: 'zara' },
    }),
  );
  const numbers = await month(r);
  expect(named(numbers, 'Jedzenie').spent).toBe(140);
  const split = await get(r, `savings/split?month=${NOW}`);
  const before = await by();

  const { items, declined } = await get(r, 'envelopes/join');
  expect(declined).toBe(false);
  expect(
    items.map((i: { id: string; name: string; categories: { name: string }[] }) => [
      i.id,
      i.name,
      i.categories.map((c) => c.name),
    ]),
  ).toEqual([
    [`envelope:${food}`, 'Jedzenie', ['Jedzenie i zakupy', 'Restauracje']],
    ['start:shopping', 'Zakupy', ['Inne', 'Prezenty', 'Ubrania']],
    ['start:fixed', 'Stałe opłaty', ['Mieszkanie i rachunki', 'Subskrypcje']],
  ]);
  const join = (data: object) => r.post('/api/envelopes/join', { data });
  expect((await join({ items: ['start:nic'] })).status()).toBe(409);
  // Kinds of shops sent to two of the categories that will be one.
  const kinds = () =>
    sql<{ kind: string; name: string }>(
      `SELECT k.kind, c.name FROM company_kinds k JOIN categories c ON c.id = k.category_id
       WHERE k.household_id = $1 ORDER BY 1`,
      [home],
    );
  await sql(
    `INSERT INTO company_kinds (household_id, kind, category_id)
     SELECT $1, CASE name WHEN 'Restauracje' THEN 'cinema' ELSE 'sport' END, id FROM categories
     WHERE household_id = $1 AND name IN ('Restauracje', 'Jedzenie i zakupy')`,
    [home],
  );
  await ok(join({ items: items.map((i: { id: string }) => i.id) }));
  expect((await kinds()).map((k) => k.name)).toEqual(['Jedzenie', 'Jedzenie']);

  const after = await month(r);
  // Payments give themselves what they cost, so only the money to distribute is smaller by them.
  expect(after.money).toEqual({ ...numbers.money, pool: numbers.money.pool - 343 });
  expect(named(after, 'Jedzenie')).toMatchObject({ spent: 140, amount: 500 });
  expect(named(after, 'Zakupy')).toMatchObject({ spent: 260, amount: 290 });
  expect(after.fixed.other).toEqual({ amount: 343, count: 2 });
  expect(await by()).toMatchObject({
    LIDL: 'Jedzenie',
    KFC: 'Jedzenie',
    ZARA: 'Zakupy',
    TAURON: 'Stałe opłaty',
  });
  expect((await get(r, 'bank/rules')).map((x: { category: string }) => x.category)).toEqual(['Zakupy']);
  const joined = await get(r, `savings/split?month=${NOW}`);
  for (const k of ['income', 'saved']) expect(joined[k], k).toBe(split[k]);
  expect(joined.needs + joined.wants).toBeCloseTo(split.needs + split.wants, 2);
  // Companies land in the new envelopes.
  await upload(r, [[`${NOW}-02`, 'EMPIK', '', -5]], undefined, 'b.csv');
  expect((await get(r, 'envelopes/join')).items).toEqual([]);

  await ok(r.post('/api/envelopes/join/undo'));
  expect(await by()).toMatchObject(before);
  expect(await kinds()).toEqual([
    { kind: 'cinema', name: 'Restauracje' },
    { kind: 'sport', name: 'Jedzenie i zakupy' },
  ]);
  const back = await month(r);
  expect(back.envelopes.map((e: { name: string }) => e.name)).toEqual(['Jedzenie', 'Ubrania']);
  expect(named(back, 'Ubrania')).toMatchObject({ amount: 290, spent: 200 });
  expect((await r.post('/api/envelopes/join/undo')).status()).toBe(404);
  await ok(r.post('/api/envelopes/join/decline'));
  expect((await get(r, 'envelopes/join')).declined).toBe(true);
  expect(home).toBeGreaterThan(0);
});

test('an earlier home without envelopes starts with its categories joined', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await earlier(r);
  await upload(r, [
    [`${LAST}-05`, 'ZARA', '', -95],
    [`${LAST}-06`, 'ALLEGRO', '', -100],
  ]);
  const { items, known } = await get(r, `envelopes/start?month=${NOW}`);
  expect(known).toBe(true);
  expect(items[3]).toMatchObject({
    name: 'Zakupy',
    usual: 195,
    amount: 200,
    joins: ['Inne', 'Prezenty', 'Ubrania'],
  });
  await ok(
    r.post('/api/envelopes/start', { data: { month: NOW, items: [{ key: 'shopping', amount: 200 }] } }),
  );
  expect(named(await month(r, LAST), 'Zakupy').spent).toBe(195);
});

test('a category only somebody else knows of is in no proposal, and nobody hears of it', async ({
  browser,
}) => {
  const [ola, jan] = [await person(browser), await person(browser)];
  const { householdId } = await get(ola.request, 'auth/me');
  const janId = await joinHousehold(jan, householdId, 'owner');
  await earlier(ola.request);
  await sql(
    `UPDATE categories SET user_id = $2, name = 'Tajne' WHERE household_id = $1 AND key = 'clothes'`,
    [householdId, janId],
  );
  const proposal = JSON.stringify(await get(ola.request, 'envelopes/join'));
  expect(proposal).toContain('Prezenty');
  expect(proposal).not.toContain('Tajne');
  await ok(ola.request.post('/api/envelopes/join', { data: { items: ['start:shopping'] } }));
  expect((await get(jan.request, 'bank/categories')).some((c: { name: string }) => c.name === 'Tajne')).toBe(
    true,
  );
  // An envelope under that very name: made without a word about the other one.
  await envelope(ola.request, 'Tajne', 5);
});

test('income of an account somebody does not see changes nothing for them, and a child sees no money of the home', async ({
  browser,
}) => {
  const [ola, jan, kid] = [await person(browser), await person(browser), await person(browser)];
  const { householdId } = await get(ola.request, 'auth/me');
  const janId = await joinHousehold(jan, householdId, 'owner');
  const kidId = await joinHousehold(kid, householdId, 'child');
  await envelope(ola.request, 'Jedzenie', 100);
  const own = await envelope(ola.request, 'Kieszonkowe', 50, { userId: kidId });
  await jar(ola.request, 'Rower', { target: 500, monthly: 20, userId: kidId });
  await upload(ola.request, [[`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 7000]]);
  const [account] = await get(ola.request, 'bank/accounts');
  await setLevel(janId, 'bank', account.id, 'balance');
  const his = await month(jan.request);
  expect(his.money).toMatchObject({ income: 0, pool: -170 });
  expect(JSON.stringify(his)).not.toContain('7000');
  expect((await month(ola.request)).money.pool).toBe(7000 - 170);

  const child = await month(kid.request);
  expect(child).toMatchObject({
    money: null,
    fixed: null,
    canChange: false,
    unassigned: { amount: 0, count: 0 },
  });
  expect(child.envelopes.map((e: { id: number }) => e.id)).toEqual([own]);
  expect(child.jars.map((j: { name: string }) => j.name)).toEqual(['Rower']);
});

test('shops: unknown ones go to an envelope once, words move between envelopes, an exception teaches nothing', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'STUDIO FALE 1', '', -120],
    [`${NOW}-01`, 'PHU MARKIZ 1', '', -60],
    [`${NOW}-02`, 'PHU MARKIZ 2', '', -10],
    [`${LAST}-02`, 'PHU MARKIZ 7', '', -5],
    [`${NOW}-02`, 'ORLEN 5', '', -200],
  ]);
  const [food, car] = [await envelope(r, 'Jedzenie', 100), await envelope(r, 'Transport', 300)];
  let { items } = await get(r, `envelopes/loose?month=${NOW}`);
  expect(
    items.map((s: { name: string; amount: number; count: number }) => [s.name, s.amount, s.count]),
  ).toEqual([
    ['STUDIO FALE 1', 120, 1],
    ['PHU MARKIZ 2', 70, 2],
  ]);
  const assigned = await ok(
    r.post('/api/envelopes/loose', { data: { month: NOW, key: items[1].key, envelopeId: food } }),
  );
  // With its purchase of the month before.
  expect(assigned).toMatchObject({ count: 3, before: [] });
  expect(named(await month(r), 'Jedzenie').spent).toBe(70);
  await upload(r, [[`${NOW}-03`, 'PHU MARKIZ 9', '', -1]], undefined, 'c.csv');
  expect(named(await month(r), 'Jedzenie').spent).toBe(71);
  let shops = await get(r, `envelopes/${food}/shops`);
  expect(shops.words.map((w: { pattern: string }) => w.pattern)).toEqual(['phu markiz']);
  expect(shops.recent[0]).toMatchObject({ name: 'PHU MARKIZ 9', amount: -1, canChange: true });

  // The same word in another envelope moves there, and says from where.
  const moved = await ok(r.post(`/api/envelopes/${car}/shops`, { data: { word: 'PHU Markiz' } }));
  expect(moved.from).toEqual({ envelopeId: food, name: 'Jedzenie' });
  expect((await get(r, `envelopes/${food}/shops`)).words).toEqual([]);
  expect(named(await month(r), 'Transport').spent).toBe(271);

  // Fuel on holiday: this one purchase only.
  const cats = await get(r, 'bank/categories');
  const jedzenie = cats.find((c: { name: string }) => c.name === 'Jedzenie').id;
  const orlen = (await get(r, 'bank/transactions?q=orlen')).items[0];
  await ok(r.patch(`/api/bank/transactions/${orlen.id}`, { data: { categoryId: jedzenie, once: true } }));
  expect(named(await month(r), 'Jedzenie').spent).toBe(200);
  await upload(r, [[`${NOW}-04`, 'ORLEN 6', '', -7]], undefined, 'd.csv');
  expect(named(await month(r), 'Transport').spent).toBe(78);

  // A choice by hand is learned, shown, and can be forgotten.
  const fale = (await get(r, 'bank/transactions?q=fale')).items[0];
  await ok(r.patch(`/api/bank/transactions/${fale.id}`, { data: { categoryId: jedzenie } }));
  shops = await get(r, `envelopes/${food}/shops`);
  expect(shops.learned).toEqual([{ key: 'studio fale', name: 'STUDIO FALE 1' }]);
  await ok(r.post('/api/envelopes/shops/forget', { data: { key: 'studio fale' } }));
  expect((await get(r, `envelopes/${food}/shops`)).learned).toEqual([]);
  // Taking the word back returns its purchases to no envelope.
  await ok(r.delete(`/api/bank/rules/${moved.id}`));
  ({ items } = await get(r, `envelopes/loose?month=${NOW}`));
  expect(items.map((s: { name: string }) => s.name)).toEqual([expect.stringContaining('PHU MARKIZ')]);
  expect(
    (await r.post('/api/envelopes/loose', { data: { month: NOW, key: 'nic', envelopeId: food } })).status(),
  ).toBe(404);
});

test('words made of a purchase hidden from a person, and the purchase itself, are not shown to them', async ({
  browser,
}) => {
  const [ola, jan] = [await person(browser), await person(browser)];
  const { householdId } = await get(ola.request, 'auth/me');
  const janId = await joinHousehold(jan, householdId, 'owner');
  await upload(ola.request, [
    [`${NOW}-01`, 'TAJNY SKLEP', '', -120],
    [`${NOW}-01`, 'INNY SKLEP', '', -20],
  ]);
  const gifts = await envelope(ola.request, 'Prezenty', 100);
  const { items } = await get(ola.request, 'bank/transactions?q=tajny');
  const category = (await get(ola.request, 'bank/categories')).find(
    (c: { name: string }) => c.name === 'Prezenty',
  ).id;
  await ok(
    ola.request.patch(`/api/bank/transactions/${items[0].id}`, {
      data: { categoryId: category, rule: 'tajny' },
    }),
  );
  await ok(
    ola.request.put(`/api/bank/transactions/${items[0].id}/privacy`, {
      data: { hiddenFrom: [janId], until: null },
    }),
  );
  for (const path of [
    `envelopes/${gifts}/shops`,
    `envelopes/loose?month=${NOW}`,
    `envelopes?month=${NOW}`,
    `budget?month=${NOW}`,
  ])
    expect(JSON.stringify(await get(jan.request, path)).toLowerCase(), path).not.toContain('tajny');
  const budget = await get(jan.request, `budget?month=${NOW}`);
  expect(budget.groups.map((g: { name: string; amount: number }) => [g.name, g.amount])).toEqual([
    ['Bez koperty', 20],
    ['Wydatki osobiste', 120],
  ]);
  expect((await month(jan.request)).personal[0].amount).toBe(120);
});

test('the shares of Budget add up to the spending of the month', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'LIDL', '', -100.05],
    [`${NOW}-01`, 'LIDL 2', '', -50],
    [`${NOW}-01`, 'NETFLIX.COM', '', -43],
    [`${NOW}-02`, 'CZYNSZ', '', -890],
    [`${NOW}-01`, 'Cokolwiek', '', -7.5],
  ]);
  await envelope(r, 'Jedzenie', 100, { color: 6 });
  await jar(r, 'Wakacje', { monthly: 300 });
  await ok(
    r.post('/api/bills', { data: { name: 'Czynsz', amount: 890, cycle: 'monthly', anchor: `${NOW}-01` } }),
  );
  const b = await get(r, `budget?month=${NOW}`);
  expect(
    b.groups.map((g: { name: string; color: number | null; amount: number }) => [g.name, g.color, g.amount]),
  ).toEqual([
    ['Stałe opłaty', 0, 933],
    ['Jedzenie', 6, 150.05],
    ['Bez koperty', null, 7.5],
  ]);
  const sum = b.groups.reduce((s: number, g: { amount: number }) => s + g.amount, 0);
  expect(sum).toBeCloseTo(b.expenses, 2);
  expect(sum).toBeCloseTo((await month(r)).money.spent, 2);
  expect(b.groups[1].shops).toEqual([{ name: 'LIDL', amount: 150.05, count: 2 }]);
  expect(b.jars).toBe(300);
});

test('one number for the same thing on every screen, in the agent tools and in the file with own data', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  const r = page.request;
  await upload(r, [
    [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 8000],
    [`${NOW}-01`, 'BIEDRONKA', '', -260.5],
    [`${NOW}-01`, 'ORLEN', '', -90],
    [`${NOW}-01`, 'Pracownia Mak', '', -33.3],
    [`${NOW}-01`, 'Czynsz', 'Wspólnota', -780],
  ]);
  const accountId = (await get(r, 'bank/accounts'))[0].id;
  await ok(
    r.post('/api/bills', {
      data: {
        name: 'Czynsz',
        amount: 780,
        cycle: 'monthly',
        anchor: `${NOW}-01`,
        accountId,
        pattern: 'czynsz',
      },
    }),
  );
  const light = await ok(
    r.post('/api/bills', {
      data: { name: 'Prąd', amount: 180, cycle: 'monthly', anchor: `${NOW}-28`, varies: true },
    }),
  );
  await ok(r.put(`/api/bills/${light.id}/actual`, { data: { month: NOW, amount: 195.4 } }));
  const food = await envelope(r, 'Jedzenie', 1000);
  await envelope(r, 'Transport', 50);
  const trip = await jar(r, 'Wakacje', { target: 6000, monthly: 500, initial: 400 });
  await ok(
    r.post('/api/envelopes/moves', {
      data: { month: NOW, from: { envelope: food }, to: { jar: trip }, amount: 20.2 },
    }),
  );

  const m = await month(r);
  expect(m.money.pool).toBeCloseTo(8000 - 1000 - 50 - 780 - 195.4 - 500, 2);
  const budget = await get(r, `budget?month=${NOW}`);
  expect(budget.expenses).toBe(m.money.spent);
  expect(budget.jars).toBe(520.2);
  for (const e of m.envelopes)
    expect(budget.groups.find((g: { envelopeId: number }) => g.envelopeId === e.id)).toMatchObject({
      name: e.name,
      color: e.color,
      amount: e.spent,
    });
  const totals = await get(r, `bank/transactions/totals?from=${NOW}-01&to=${NOW}-28`);
  expect(totals.expenses).toBe(m.money.spent);

  const { budget: card } = await get(r, 'dashboard');
  expect(card).toMatchObject({ pool: m.money.pool, left: m.totals.left, spent: m.totals.spent });
  expect(
    card.envelopes
      .filter((e: { over: boolean }) => e.over)
      .map((e: { name: string; left: number }) => [e.name, e.left]),
  ).toEqual([['Transport', -40]]);
  const saved = (await get(r, 'savings/jars')).items[0];
  expect([saved.saved, saved.monthly]).toEqual([m.jars[0].saved, m.jars[0].monthly]);
  expect(saved.saved).toBe(920.2);
  expect((await get(r, 'savings')).envelopes).toMatchObject({ left: m.totals.left, pool: m.money.pool });

  const { client, call } = await mcp(baseURL!, await apiToken(r));
  const told = (await call('get_envelopes', { month: NOW })).data;
  expect(told.money.pool).toBe(m.money.pool);
  expect(told.fixed.amount).toBe(m.fixed.amount);
  expect(
    told.envelopes.map((e: { name: string; color: number; left: number }) => [e.name, e.color, e.left]),
  ).toEqual(m.envelopes.map((e: { name: string; color: number; left: number }) => [e.name, e.color, e.left]));
  await client.close();

  const { tables } = await get(r, 'account/export');
  expect(tables.envelopes).toHaveLength(2);
  expect(tables.envelope_moves).toHaveLength(1);
  expect(tables.bill_actuals).toHaveLength(1);
  for (const t of ['envelope_plans', 'envelope_categories', 'jars', 'jar_plans', 'bills'])
    expect(tables[t].length, t).toBeGreaterThan(0);
});
