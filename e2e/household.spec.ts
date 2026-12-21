import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { FakeImap } from '../apps/api/src/testing/imap-server';
import { writeMail } from '../apps/api/src/testing/mail';
import {
  joinHousehold,
  type Kind,
  type Level,
  mbankFile,
  type Role,
  setLevel,
  share,
  sql,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';

/**
 * One household: Ola and Ela run it, Jan imports and exports, Ewa only looks, Kuba is a child. Ola's accounts are
 * open to the others in full, by balance only, or hidden; one bank account is shared; Jan has his own.
 * Tomek lives in another household. Every person and every account is checked on every route.
 */

interface Person {
  name: string;
  role: Role;
  page: Page;
  id: number;
  householdId: number;
}

interface Account {
  kind: Kind;
  label: string;
  id: number;
  owner: number | null;
  /** Level chosen for the other people; none: the default. */
  level?: Level;
  /** A row inside: transaction, operation added by hand, loan change. */
  row: number;
  importId?: number;
  spent?: number;
  balance?: number;
}

const LEVELS: Level[] = ['full', 'balance', 'hidden'];
const WRITERS: Role[] = ['owner'];
const IMPORTERS: Role[] = ['owner', 'importer'];

let people: Person[] = [];
let accounts: Account[] = [];

test.describe.configure({ mode: 'serial' });

async function person(browser: Browser, name: string, role: Role, householdId?: number): Promise<Person> {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  if (householdId) await joinHousehold(page, householdId, role);
  return { name, role, page, id: me.id, householdId: householdId ?? me.householdId };
}

function seen(p: Person, a: Account): Level {
  if (p.householdId !== people[0].householdId) return 'hidden';
  if (a.owner === p.id) return 'full';
  if (p.role === 'child')
    return a.owner === null ? 'hidden' : a.level === 'full' ? 'balance' : (a.level ?? 'hidden');
  return a.owner === null ? 'full' : (a.level ?? 'full');
}

/** An administrator changes every account they see in full, also of another adult. */
const writes = (p: Person, a: Account) => WRITERS.includes(p.role) && seen(p, a) === 'full';
/** An importer uploads to own and shared accounts, and takes back only own uploads. */
const uploads = (p: Person, a: Account) =>
  writes(p, a) || (p.role === 'importer' && (a.owner === null || a.owner === p.id));

/** What a refused change of the account answers: the role first, then a hidden account stays unknown. */
const refused = (p: Person, a: Account) => (WRITERS.includes(p.role) && seen(p, a) === 'hidden' ? 404 : 403);
const refusedUpload = (p: Person, a: Account) =>
  IMPORTERS.includes(p.role) && seen(p, a) === 'hidden' ? 404 : 403;
/** Rows of an account are only seen in full, so a balance-only account answers like a missing row. */
const refusedRow = (p: Person, a: Account) =>
  !WRITERS.includes(p.role) ? 403 : seen(p, a) === 'full' ? 403 : 404;

test.beforeAll(async ({ browser }) => {
  const ola = await person(browser, 'Ola', 'owner');
  const h = ola.householdId;
  people = [
    ola,
    // An administrator until his own accounts are there.
    await person(browser, 'Jan', 'owner', h),
    await person(browser, 'Ela', 'owner', h),
    await person(browser, 'Ewa', 'viewer', h),
    await person(browser, 'Kuba', 'child', h),
    await person(browser, 'Tomek', 'owner'),
  ];
  const [, jan, ela, ewa, kuba] = people;
  const others = [jan, ela, ewa, kuba];
  const o = ola.page.request;
  accounts = [];

  for (const [i, level] of LEVELS.entries()) {
    const spent = 2 ** i;
    const file = mbankFile(
      [[`2026-12-0${i + 1}`, `Zakupy ${level}`, '', -spent]],
      `11 1140 2004 0000 3002 0000 000${i}`,
      `${level}.csv`,
    );
    const imp = await (await uploadBank(o, file)).json();
    const tx = (await (await o.get(`/api/bank/transactions?account=${imp.accountId}`)).json()).items[0];
    const balance = 100 * 2 ** i;
    await o.patch(`/api/bank/accounts/${imp.accountId}`, { data: { balance, balanceDate: '2026-12-20' } });
    accounts.push({
      kind: 'bank',
      label: `bank ${level}`,
      id: imp.accountId,
      owner: ola.id,
      level,
      row: tx.id,
      importId: imp.id,
      spent,
      balance,
    });

    const xtb = await (
      await upload(
        o,
        xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']], `2000${i}`),
      )
    ).json();
    const op = await (
      await o.post('/api/investments/operations', {
        data: { accountId: xtb.accountId, items: [{ type: 'deposit', date: '2024-01-03', amount: 5 }] },
      })
    ).json();
    accounts.push({
      kind: 'broker',
      label: `broker ${level}`,
      id: xtb.accountId,
      owner: ola.id,
      level,
      row: op.rows[0].id,
      importId: xtb.id,
    });

    const loan = await (
      await o.post('/api/loans', {
        data: {
          name: `Kredyt ${level}`,
          amount: 1000,
          firstDue: '2024-01-15',
          months: 12,
          rate: 5,
          kind: 'equal',
        },
      })
    ).json();
    const event = await (
      await o.post(`/api/loans/${loan.id}/events`, { data: { type: 'rate', date: '2024-06-01', rate: 6 } })
    ).json();
    accounts.push({ kind: 'loan', label: `loan ${level}`, id: loan.id, owner: ola.id, level, row: event.id });

    for (const a of accounts.slice(-3)) for (const p of others) await setLevel(p.id, a.kind, a.id, level);
  }

  const shared = await (
    await uploadBank(
      o,
      mbankFile([['2026-12-04', 'Wspólne zakupy', '', -8]], '22 1140 2004 0000 3002 0000 0009'),
    )
  ).json();
  await share('bank', shared.accountId);
  await o.patch(`/api/bank/accounts/${shared.accountId}`, {
    data: { balance: 800, balanceDate: '2026-12-20' },
  });
  const sharedTx = (await (await o.get(`/api/bank/transactions?account=${shared.accountId}`)).json())
    .items[0];
  accounts.push({
    kind: 'bank',
    label: 'bank shared',
    id: shared.accountId,
    owner: null,
    row: sharedTx.id,
    importId: shared.id,
    spent: 8,
    balance: 800,
  });

  const own = await (
    await uploadBank(
      jan.page.request,
      mbankFile([['2026-12-05', 'Zakupy Jana', '', -16]], '33 1140 2004 0000 3002 0000 0008'),
    )
  ).json();
  const ownTx = (await (await jan.page.request.get(`/api/bank/transactions?account=${own.accountId}`)).json())
    .items[0];
  await jan.page.request.patch(`/api/bank/accounts/${own.accountId}`, {
    data: { balance: 1600, balanceDate: '2026-12-20' },
  });
  accounts.push({
    kind: 'bank',
    label: 'bank of Jan',
    id: own.accountId,
    owner: jan.id,
    row: ownTx.id,
    importId: own.id,
    spent: 16,
    balance: 1600,
  });
  await sql("UPDATE users SET role = 'importer' WHERE id = $1", [jan.id]);
  jan.role = 'importer';
  expect(ewa.id).toBeGreaterThan(0);
  expect(kuba.id).toBeGreaterThan(0);
});

test.afterAll(async () => {
  for (const p of people) await p.page.close();
});

test('bank accounts and transactions follow the role and the level', async () => {
  for (const p of people) {
    const r = p.page.request;
    const list = await (await r.get('/api/bank/accounts')).json();
    for (const a of accounts.filter((x) => x.kind === 'bank')) {
      const at = `${p.name} / ${a.label}`;
      const level = seen(p, a);
      const row = list.find((x: { id: number }) => x.id === a.id);
      if (level === 'hidden') expect(row, at).toBeUndefined();
      else expect(row, at).toMatchObject({ level, balance: a.balance, count: level === 'full' ? 1 : null });

      const txs = await (await r.get(`/api/bank/transactions?account=${a.id}`)).json();
      expect(txs.total, at).toBe(level === 'full' ? 1 : 0);
      expect((await (await r.get(`/api/bank/transactions/totals?account=${a.id}`)).json()).count, at).toBe(
        level === 'full' ? 1 : 0,
      );

      const rename = await r.patch(`/api/bank/accounts/${a.id}`, { data: { name: row?.name ?? 'x' } });
      expect(rename.status(), at).toBe(writes(p, a) ? 204 : refused(p, a));

      const add = await r.post('/api/bank/transactions', {
        data: { accountId: a.id, date: '2026-11-01', amount: -1, description: 'Próba' },
      });
      expect(add.status(), at).toBe(writes(p, a) ? 201 : refused(p, a));
      if (add.ok())
        expect((await r.delete(`/api/bank/transactions/${(await add.json()).id}`)).status()).toBe(204);

      const mark = await r.patch(`/api/bank/transactions/${a.row}`, { data: { transfer: false } });
      expect(mark.status(), at).toBe(writes(p, a) ? 200 : refusedRow(p, a));
      if (!writes(p, a))
        expect((await r.delete(`/api/bank/transactions/${a.row}`)).status(), at).toBe(refusedRow(p, a));
      const [{ category_id: categoryId }] = await sql<{ category_id: number | null }>(
        'SELECT category_id FROM bank_tx WHERE id = $1',
        [a.row],
      );
      const bulk = await r.post('/api/bank/transactions/bulk', { data: { ids: [a.row], transfer: false } });
      expect(bulk.status(), at).toBe(writes(p, a) ? 201 : refusedRow(p, a));
      const assign = await r.post('/api/bank/transactions/assign', {
        data: { items: [{ id: a.row, categoryId }] },
      });
      expect(assign.status(), at).toBe(writes(p, a) ? 201 : refusedRow(p, a));
      const tags = await r.patch(`/api/bank/transactions/${a.row}`, { data: { tags: [] } });
      expect(tags.status(), at).toBe(writes(p, a) ? 200 : refusedRow(p, a));
      expect(await (await r.get('/api/bank/tags')).json(), at).toEqual([]);

      const into = await r.post('/api/bank/preview', {
        multipart: { file: mbankFile([['2026-12-02', 'X', '', -1]]), accountId: String(a.id) },
      });
      expect(into.status(), at).toBe(uploads(p, a) ? 201 : refusedUpload(p, a));
    }
  }
});

test('the search finds only what each person sees', async () => {
  const [ola, , , , kuba] = people;
  for (const userId of [null, kuba.id])
    await ola.page.request.post('/api/envelopes', {
      data: {
        month: '2026-12',
        name: `Zakupy dla ${userId ? 'Kuby' : 'domu'}`,
        amount: 1,
        userId,
      },
    });
  for (const p of people) {
    const r = p.page.request;
    const home = p.householdId === ola.householdId;
    const found = await (await r.get('/api/search?q=zakupy')).json();
    const ids = (rows: { id: number }[]) => rows.map((x) => x.id).sort((a, b) => a - b);
    const expected = (kind: Kind, level: (l: Level) => boolean) =>
      accounts
        .filter((a) => a.kind === kind && level(seen(p, a)))
        .map((a) => a.id)
        .sort((a, b) => a - b);
    const rowsSeen = accounts
      .filter((a) => a.kind === 'bank' && seen(p, a) === 'full')
      .map((a) => a.row)
      .sort((a, b) => a - b);
    expect(ids(found.transactions), p.name).toEqual(rowsSeen);
    expect(found.envelopes.map((e: { name: string }) => e.name).sort(), p.name).toEqual(
      !home ? [] : p.role === 'child' ? ['Zakupy dla Kuby'] : ['Zakupy dla Kuby', 'Zakupy dla domu'],
    );
    const loans = await (await r.get('/api/search?q=kredyt')).json();
    expect(ids(loans.loans), p.name).toEqual(expected('loan', (l) => l !== 'hidden'));
    const instruments = await (await r.get('/api/search?q=AAA')).json();
    expect(instruments.instruments.length, p.name).toBe(
      expected('broker', (l) => l === 'full').length ? 1 : 0,
    );
  }
  await sql("DELETE FROM envelopes WHERE household_id = $1 AND name LIKE 'Zakupy dla %'", [ola.householdId]);
});

test('brokerage accounts show only their value below the full level', async () => {
  for (const p of people) {
    const r = p.page.request;
    const portfolio = await (await r.get('/api/investments/portfolio')).json();
    const imports = (await (await r.get('/api/imports')).json()).items.map((i: { id: number }) => i.id);
    for (const a of accounts.filter((x) => x.kind === 'broker')) {
      const at = `${p.name} / ${a.label}`;
      const level = seen(p, a);
      const row = portfolio.accounts.find((x: { id: number }) => x.id === a.id);
      if (level === 'hidden') expect(row, at).toBeUndefined();
      else expect(row, at).toMatchObject({ level, value: expect.any(Number) });
      expect(imports.includes(a.importId), at).toBe(level === 'full');

      const ops = await (await r.get(`/api/investments/operations?account=${a.id}`)).json();
      expect(ops.total, at).toBe(level === 'full' ? 2 : 0);
      const series = await (await r.get(`/api/investments/series?account=${a.id}`)).json();
      expect(series.dates.length > 0, at).toBe(level === 'full');
      const one = await (await r.get(`/api/investments/portfolio?account=${a.id}`)).json();
      expect(one.holdings.length, at).toBe(level === 'full' ? 1 : 0);
      const mix = await (await r.get(`/api/investments/mix?account=${a.id}`)).json();
      expect(mix.instruments.length, at).toBe(level === 'full' ? 1 : 0);

      const rename = await r.patch(`/api/investments/accounts/${a.id}`, { data: { name: row?.name ?? 'x' } });
      expect(rename.status(), at).toBe(writes(p, a) ? 200 : refused(p, a));
      const add = await r.post('/api/investments/operations', {
        data: { accountId: a.id, items: [{ type: 'deposit', date: '2024-01-04', amount: 1 }] },
      });
      expect(add.status(), at).toBe(writes(p, a) ? 201 : refused(p, a));
      if (add.ok()) {
        const id = (await add.json()).rows[0].id;
        expect((await r.delete(`/api/investments/operations/${id}`)).status()).toBe(204);
      }
      if (!writes(p, a)) {
        expect((await r.delete(`/api/investments/operations/${a.row}`)).status(), at).toBe(refusedRow(p, a));
        // An importer gets past the role, but takes back only own uploads.
        const undo = p.role === 'importer' && level !== 'full' ? 404 : refusedRow(p, a);
        expect((await r.delete(`/api/imports/${a.importId}`)).status(), at).toBe(undo);
      }
    }
    const instrument =
      (await (await r.get('/api/investments/portfolio')).json()).holdings[0]?.instrumentId ?? 1;
    const symbol = await r.patch(`/api/investments/instruments/${instrument}`, {
      data: { yahooSymbol: null },
    });
    expect(symbol.status(), p.name).toBe(!WRITERS.includes(p.role) ? 403 : p.name === 'Tomek' ? 404 : 204);
  }
});

test('a loan below the full level shows its balance but not its schedule or changes', async () => {
  for (const p of people) {
    const r = p.page.request;
    const list = await (await r.get('/api/loans')).json();
    for (const a of accounts.filter((x) => x.kind === 'loan')) {
      const at = `${p.name} / ${a.label}`;
      const level = seen(p, a);
      const row = list.find((x: { id: number }) => x.id === a.id);
      if (level === 'hidden') expect(row, at).toBeUndefined();
      else expect(row, at).toMatchObject({ level, balance: expect.any(Number) });
      expect((await r.get(`/api/loans/${a.id}`)).status(), at).toBe(level === 'full' ? 200 : 404);
      expect((await r.get(`/api/loans/${a.id}/simulate?amount=100`)).status(), at).toBe(
        level === 'full' ? 200 : 404,
      );
      // The loan is paid off, so a seen one answers that there is nothing to change.
      expect((await r.get(`/api/loans/${a.id}/annex?cost=100&rate=4&months=12`)).status(), at).toBe(
        level === 'full' ? 400 : 404,
      );
      if (level === 'full') {
        const { loan } = await (await r.get(`/api/loans/${a.id}`)).json();
        const { id: _, ...body } = loan;
        const edit = await r.put(`/api/loans/${a.id}`, { data: body });
        expect(edit.status(), at).toBe(writes(p, a) ? 204 : refusedRow(p, a));
      }

      const add = await r.post(`/api/loans/${a.id}/events`, {
        data: { type: 'rate', date: '2024-07-01', rate: 7 },
      });
      expect(add.status(), at).toBe(writes(p, a) ? 201 : refusedRow(p, a));
      if (add.ok()) {
        expect((await r.delete(`/api/loans/${a.id}/events/${(await add.json()).id}`)).status()).toBe(204);
      } else {
        expect((await r.delete(`/api/loans/${a.id}/events/${a.row}`)).status(), at).toBe(refusedRow(p, a));
        expect((await r.delete(`/api/loans/${a.id}`)).status(), at).toBe(refused(p, a));
      }
    }
  }
});

test('the loan form offers accounts seen in full; an installment answers like its transaction', async () => {
  for (const p of people) {
    const r = p.page.request;
    const choices = await r.get('/api/loans/choices');
    expect(choices.status(), p.name).toBe(200);
    const offered = (await choices.json()).accounts.map((a: { id: number }) => a.id);
    for (const a of accounts.filter((x) => x.kind === 'bank')) {
      const at = `${p.name} / ${a.label}`;
      const full = seen(p, a) === 'full';
      expect(offered.includes(a.id), at).toBe(full);
      expect((await r.get(`/api/loans/payment/${a.row}`)).status(), at).toBe(full ? 200 : 404);
    }
  }
});

test('envelopes and categories belong to the household; spending counts what each sees', async () => {
  const [ola] = people;
  await ola.page.request.post('/api/envelopes', {
    data: { month: '2026-12', name: 'Dom', amount: 100 },
  });
  const categories = await (await ola.page.request.get('/api/bank/categories')).json();
  const rule = await ola.page.request.patch(`/api/bank/transactions/${accounts[0].row}`, {
    data: { categoryId: categories[0].id, rule: 'zakupy full' },
  });
  expect(rule.ok()).toBe(true);

  for (const p of people) {
    const r = p.page.request;
    const home = p.householdId === ola.householdId;
    const month = await (await r.get('/api/envelopes?month=2026-12')).json();
    expect(
      month.envelopes.map((e: { name: string }) => e.name),
      p.name,
    ).toEqual(home && p.role !== 'child' ? ['Dom'] : []);
    const spent = accounts
      .filter((a) => a.kind === 'bank' && seen(p, a) === 'full')
      .reduce((s, a) => s + a.spent!, 0);
    // A child does not see the money of the whole home.
    const all = month.money?.spent ?? month.totals.spent + month.unassigned.amount;
    expect(all, p.name).toBe(spent);
    expect((await (await r.get('/api/bank/transactions/totals')).json()).expenses, p.name).toBe(spent);
    const names = (await (await r.get('/api/bank/categories')).json()).map((c: { id: number }) => c.id);
    expect(names.includes(categories[0].id), p.name).toBe(home);
    const rules = (await (await r.get('/api/bank/rules')).json()).map((x: { pattern: string }) => x.pattern);
    // The word comes from a purchase, so it is known to whoever sees that one.
    expect(rules.includes('zakupy full'), p.name).toBe(seen(p, accounts[0]) === 'full');

    const create = await r.post('/api/envelopes', {
      data: { month: '2026-12', name: `Próba ${p.name}`, amount: 1 },
    });
    expect(create.status(), p.name).toBe(WRITERS.includes(p.role) ? 201 : 403);
    if (create.ok())
      expect((await r.delete(`/api/envelopes/${(await create.json()).id}`)).status()).toBe(204);
    expect((await r.post('/api/bank/categories', { data: { name: `Kat ${p.name}` } })).status(), p.name).toBe(
      WRITERS.includes(p.role) ? 201 : 403,
    );
    for (const [route, data] of [
      ['moves', { month: '2026-12', from: {}, to: {}, amount: 1 }],
      ['start', { month: '2026-12', items: [{ key: 'nothing', amount: 1 }] }],
    ] as const) {
      expect((await r.post(`/api/envelopes/${route}`, { data })).status(), `${p.name} ${route}`).toBe(
        WRITERS.includes(p.role) ? 400 : 403,
      );
    }
  }
});

test('regular payments follow the account they are paid from', async () => {
  const [ola] = people;
  const bill = (name: string, accountId: number | null) => ({
    name,
    amount: 10,
    cycle: 'monthly',
    anchor: '2027-01-10',
    accountId,
  });
  const made: { name: string; account: Account | null; id: number }[] = [];
  for (const a of accounts.filter((x) => x.kind === 'bank')) {
    const r = await ola.page.request.post('/api/bills', { data: bill(`Płatność ${a.label}`, a.id) });
    expect(r.status(), a.label).toBe(201);
    made.push({ name: `Płatność ${a.label}`, account: a, id: (await r.json()).id });
  }
  const home = await ola.page.request.post('/api/bills', { data: bill('Płatność domu', null) });
  made.push({ name: 'Płatność domu', account: null, id: (await home.json()).id });

  for (const p of people) {
    const r = p.page.request;
    const inHome = p.householdId === ola.householdId;
    // A payment without an account is the whole home's, so not a child's.
    const visible = made.filter((b) =>
      b.account ? seen(p, b.account) === 'full' : inHome && p.role !== 'child',
    );
    const names = (await (await r.get('/api/bills')).json()).bills.map((b: { name: string }) => b.name);
    expect(names.sort(), p.name).toEqual(visible.map((b) => b.name).sort());
    const { ahead } = await (await r.get('/api/dashboard?day=2027-01-05')).json();
    expect(ahead.amount, p.name).toBe(10 * visible.length);
    for (const e of ahead.next)
      expect(
        visible.map((b) => b.name),
        p.name,
      ).toContain(e.name);
    for (const a of accounts.filter((x) => x.kind === 'bank')) {
      const tried = await r.post('/api/bills', { data: bill(`Próba ${p.name}`, a.id) });
      expect(tried.status(), `${p.name} ${a.label}`).toBe(
        !WRITERS.includes(p.role) ? 403 : seen(p, a) === 'full' ? 201 : 404,
      );
      if (tried.ok()) expect((await r.delete(`/api/bills/${(await tried.json()).id}`)).status()).toBe(204);
    }
    for (const b of made.filter((x) => !visible.includes(x)))
      expect((await r.delete(`/api/bills/${b.id}`)).status(), `${p.name} ${b.name}`).toBe(
        WRITERS.includes(p.role) ? 404 : 403,
      );
  }
  await sql('DELETE FROM bills WHERE household_id = $1', [ola.householdId]);
});

test('payment reminders follow the account they are paid from', async () => {
  const [ola] = people;
  const made: { name: string; account: Account }[] = [];
  for (const a of accounts.filter((x) => x.kind === 'bank')) {
    const owner = ola;
    const name = `Przypomnij ${a.label}`;
    const r = await owner.page.request.post('/api/bills', {
      data: { name, amount: 10, cycle: 'monthly', anchor: '2027-01-10', accountId: a.id },
    });
    expect(r.status(), a.label).toBe(201);
    made.push({ name, account: a });
  }
  for (const p of people) {
    const due = (await (await p.page.request.get('/api/reminders?day=2027-01-08')).json()).due;
    const texts = due
      .filter((r: { kind: string }) => r.kind === 'payment')
      .map((r: { text: string }) => r.text);
    const visible = made.filter((b) => seen(p, b.account) === 'full');
    expect(texts.length, p.name).toBe(visible.length);
    for (const b of made)
      expect(
        texts.some((t: string) => t.startsWith(`Płatność ${b.name}:`)),
        `${p.name} ${b.name}`,
      ).toBe(visible.includes(b));
  }
  await sql('DELETE FROM bills WHERE household_id = $1', [ola.householdId]);
});

test('the dashboard and the data download show what the person sees', async () => {
  for (const p of people) {
    const r = p.page.request;
    const bank = accounts.filter((a) => a.kind === 'bank');
    const visible = bank.filter((a) => seen(p, a) !== 'hidden');
    const dashboard = await (await r.get('/api/dashboard?day=2026-12-22')).json();
    expect(dashboard.savings.bank, p.name).toBe(visible.reduce((s, a) => s + a.balance!, 0));
    expect(dashboard.recent.length, p.name).toBe(bank.filter((a) => seen(p, a) === 'full').length);
    const open = (kind: Kind) => accounts.filter((a) => a.kind === kind && seen(p, a) === 'full');
    const { trends } = dashboard;
    expect(trends.accounts.change, p.name).toBe(
      open('bank').length ? -open('bank').reduce((s, a) => s + a.spent!, 0) : null,
    );
    expect(trends.investments !== null, p.name).toBe(open('broker').length > 0);
    expect(trends.loans.change !== null, p.name).toBe(open('loan').length > 0);
    const ids = dashboard.accounts.map((a: { kind: string; id: number }) => `${a.kind}:${a.id}`);
    for (const a of accounts.filter((x) => x.kind !== 'loan')) {
      expect(ids.includes(`${a.kind}:${a.id}`), `${p.name} / ${a.label}`).toBe(seen(p, a) !== 'hidden');
    }

    const download = await r.get('/api/account/export');
    expect(download.status(), p.name).toBe(IMPORTERS.includes(p.role) ? 200 : 403);
    if (!download.ok()) continue;
    const data = (await download.json()).tables;
    for (const [kind, table] of [
      ['bank', 'bank_accounts'],
      ['broker', 'broker_accounts'],
      ['loan', 'loans'],
    ] as const) {
      const full = accounts.filter((a) => a.kind === kind && seen(p, a) === 'full').map((a) => a.id);
      expect(data[table].map((x: { id: number }) => x.id).sort(), `${p.name} / ${table}`).toEqual(
        full.sort(),
      );
    }
    expect(data.bank_tx.length, p.name).toBe(bank.filter((a) => seen(p, a) === 'full').length);
    expect(JSON.stringify(data), p.name).not.toMatch(/household_id|user_id|_hash/);
  }
});

test('a yearly report counts what the person sees in full and says what it leaves out', async () => {
  for (const p of people) {
    const r = await (await p.page.request.get('/api/reports/2026?day=2026-12-22')).json();
    const full = accounts.filter((a) => seen(p, a) === 'full');
    const spent = full.filter((a) => a.kind === 'bank').reduce((s, a) => s + a.spent!, 0);
    expect(r.flow.total.expenses, p.name).toBe(spent);
    expect(r.skipped.balanceOnly, p.name).toBe(accounts.filter((a) => seen(p, a) === 'balance').length);
    expect(r.loans.loans.length, p.name).toBe(full.filter((a) => a.kind === 'loan').length);
  }
});

test('an MCP token sees and changes exactly what its owner may', async ({ baseURL }) => {
  for (const p of people) {
    const token = (
      await (
        await p.page.request.post('/api/auth/tokens', { data: { name: 'Agent', password: 'correct-horse' } })
      ).json()
    ).token;
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('/api/mcp', baseURL), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      const text = (r.content as { text: string }[])[0].text;
      // A role that only looks has no tools that write, and the SDK answers an unknown tool in plain text.
      return { error: r.isError === true, data: r.isError ? text : JSON.parse(text) };
    };
    const listed = (await call('list_accounts')).data.map((a: { id: number }) => a.id);
    const portfolio = (await call('get_portfolio')).data;
    for (const a of accounts.filter((x) => x.kind === 'broker')) {
      const at = `${p.name} / ${a.label}`;
      const level = seen(p, a);
      expect(listed.includes(a.id), at).toBe(level !== 'hidden');
      expect(
        portfolio.accounts.some((x: { id: number }) => x.id === a.id),
        at,
      ).toBe(level !== 'hidden');
      expect((await call('list_transactions', { account: a.id })).data.total, at).toBe(
        level === 'full' ? 2 : 0,
      );
      const add = await call('add_transactions', {
        accountId: a.id,
        transactions: [{ type: 'deposit', date: '2024-01-05', amount: 1 }],
      });
      expect(add.error, at).toBe(!writes(p, a));
      if (!writes(p, a)) expect((await call('delete_transaction', { id: a.row })).error, at).toBe(true);
    }
    const created = await call('create_account', { name: 'Nowy' });
    expect(created.error, p.name).toBe(!WRITERS.includes(p.role));
    await client.close();
  }
});

test('the chat sees exactly the transactions its person sees, never those of balance-only accounts', async () => {
  for (const p of people) {
    const r = p.page.request;
    await r.post('/api/chat/consent');
    const reply = await r.post('/api/chat/ask', { data: { question: 'Ile wydano na zakupy?' } });
    expect(reply.ok(), p.name).toBe(true);
    const answer = (await reply.json()).messages[1];
    const screen = await (await r.get('/api/bank/transactions?q=zakup&kind=expense')).json();
    expect(answer.sources[0].count, p.name).toBe(screen.total);
    for (const a of accounts.filter((x) => x.kind === 'bank' && x.level)) {
      expect(answer.text.includes(`Zakupy ${a.level}`), `${p.name} / ${a.label}`).toBe(seen(p, a) === 'full');
    }
    const year = new Date().getFullYear();
    const months = (
      await (
        await r.post('/api/chat/ask', { data: { question: 'Ile wydano na zakupy miesięcznie?' } })
      ).json()
    ).messages[1];
    const period = `q=zakup&from=${year}-01-01&to=${year}-12-31`;
    const totals = await (await r.get(`/api/bank/transactions/totals?${period}`)).json();
    const listed = await (await r.get(`/api/bank/transactions?${period}`)).json();
    const drawn = months.chart.series[0].values.reduce((s: number, v: number | null) => s + (v ?? 0), 0);
    expect(drawn, p.name).toBeCloseTo(totals.expenses, 2);
    expect(months.sources[0].count, p.name).toBe(listed.total);
  }
});

test('only the owner renames the household; everyone keeps their own name', async () => {
  for (const p of people) {
    const r = p.page.request;
    expect((await r.patch('/api/auth/me', { data: { name: p.name } })).status(), p.name).toBe(200);
    expect((await r.patch('/api/auth/me', { data: { household: 'Dom Testowy' } })).status(), p.name).toBe(
      p.role === 'owner' ? 200 : 403,
    );
  }
});

test('leaving a household keeps shared data for the others and hands over the household', async ({
  browser,
}) => {
  const ola = await person(browser, 'Ola', 'owner');
  const jan = await person(browser, 'Jan', 'importer', ola.householdId);
  const o = ola.page.request;
  const own = await (
    await uploadBank(
      o,
      mbankFile(
        [
          ['2026-12-02', 'Na wspólne', '', -50],
          ['2026-12-01', 'Moje', '', -1],
        ],
        '44 0000 0000 0000 0000 0000 0001',
      ),
    )
  ).json();
  const shared = await (
    await uploadBank(
      o,
      mbankFile(
        [
          ['2026-12-02', 'Od Oli', '', 50],
          ['2026-12-01', 'Wspólne', '', -2],
        ],
        '44 0000 0000 0000 0000 0000 0002',
      ),
    )
  ).json();
  await share('bank', shared.accountId);
  const inflow = async (r: typeof o) =>
    (await (await r.get(`/api/bank/transactions?account=${shared.accountId}`)).json()).items.find(
      (t: { amount: number }) => t.amount === 50,
    );
  expect((await inflow(o)).transfer).toBe(true);
  await o.post('/api/envelopes', {
    data: { month: '2026-12', name: 'Dom', amount: 1 },
  });

  expect(
    (await o.post('/api/auth/delete', { data: { password: 'correct-horse', successor: jan.id } })).status(),
  ).toBe(204);

  const j = jan.page.request;
  const me = await (await j.get('/api/auth/me')).json();
  expect(me.role).toBe('owner');
  const left = (await (await j.get('/api/bank/accounts')).json()).map((a: { id: number }) => a.id);
  expect(left).toEqual([shared.accountId]);
  expect(left).not.toContain(own.accountId);
  expect((await (await j.get('/api/bank/transactions')).json()).total).toBe(2);
  expect((await inflow(j)).transfer).toBe(false);
  expect((await (await j.get('/api/envelopes?month=2026-12')).json()).envelopes).toHaveLength(1);
  expect((await (await j.get('/api/imports')).json()).total).toBe(1);
  expect((await j.delete(`/api/imports/${shared.id}`)).status()).toBe(204);
  await ola.page.close();
  await jan.page.close();
});

test('files and entries that name no account go to the account of the person who sends them', async ({
  browser,
}) => {
  const ola = await person(browser, 'Ola', 'owner');
  const jan = await person(browser, 'Jan', 'importer', ola.householdId);
  // Another administrator may change Ola's accounts, but nothing lands there by a guess.
  const ela = await person(browser, 'Ela', 'owner', ola.householdId);
  const cash = async (p: Person) => {
    const data = { date: '2026-12-01', amount: -3, description: 'Bułki' };
    const r = await p.page.request.post('/api/bank/transactions', { data });
    const [row] = await sql<{ account_id: string }>('SELECT account_id FROM bank_tx WHERE id = $1', [
      (await r.json()).id,
    ]);
    return row.account_id;
  };
  expect(await cash(ola)).not.toBe(await cash(ela));
  const file = () => xtbFile([['Deposit', null, '2024-01-02T10:00:00', 100, 'Wpłata']], '');
  const mine = await (await upload(ola.page.request, file())).json();
  await sql(`UPDATE broker_accounts SET number = 'plik-regular' WHERE id = $1`, [mine.accountId]);
  await setLevel(jan.id, 'broker', mine.accountId, 'hidden');

  const again = await upload(ola.page.request, file());
  expect(again.status()).toBe(201);
  expect((await again.json()).accountId).toBe(mine.accountId);
  const hers = await upload(ela.page.request, file());
  expect(hers.status()).toBe(201);
  expect((await hers.json()).accountId).not.toBe(mine.accountId);

  const his = await upload(jan.page.request, file());
  expect(his.status()).toBe(201);
  const hisAccount = (await his.json()).accountId;
  expect(hisAccount).not.toBe(mine.accountId);
  expect((await upload(jan.page.request, file())).status()).toBe(201);
  const portfolio = await (await jan.page.request.get('/api/investments/portfolio')).json();
  expect(portfolio.accounts.map((a: { id: number }) => a.id)).toContain(hisAccount);
  expect(portfolio.accounts.map((a: { id: number }) => a.id)).not.toContain(mine.accountId);
  await ela.page.close();
  await ola.page.close();
  await jan.page.close();
});

test('a tax return counts only the brokerage accounts the person owns alone', async ({ browser }) => {
  const ola = await person(browser, 'Ola', 'owner');
  const others = [
    await person(browser, 'Jan', 'importer', ola.householdId),
    await person(browser, 'Ewa', 'viewer', ola.householdId),
    await person(browser, 'Kuba', 'child', ola.householdId),
  ];
  const trade = (n: number) =>
    xtbFile(
      [
        ['Stock purchase', 'AAA.PL', '2026-01-05T10:00:00', -100 * n, `OPEN BUY ${n} @ 100`],
        ['Stock sale', 'AAA.PL', '2026-02-02T10:00:00', 150 * n, `CLOSE BUY ${n} @ 150`],
      ],
      `3000${n}`,
    );
  const own = await (await upload(ola.page.request, trade(1))).json();
  const shared = await (await upload(ola.page.request, trade(2))).json();
  await share('broker', shared.accountId);
  for (const p of others) await setLevel(p.id, 'broker', own.accountId, 'full');
  const put = (p: Person) =>
    p.page.request.put('/api/tax/losses/2024', { data: { amount: 10 * (p.id % 7) + 10, deducted: 0 } });
  expect((await put(ola)).status()).toBe(204);

  const mine = await (await ola.page.request.get('/api/tax/pit38/2026')).json();
  expect(mine.sales.map((s: { account: string }) => s.account)).toHaveLength(1);
  expect(mine.revenue).toBe(150);
  for (const p of others) {
    const r = p.page.request;
    const theirs = await (await r.get('/api/tax/pit38/2026')).json();
    expect(theirs.sales, p.name).toEqual([]);
    expect(theirs.manualLosses, p.name).toEqual([]);
    expect((await r.get('/api/tax/years')).status(), p.name).toBe(200);
    expect((await put(p)).status(), p.name).toBe(IMPORTERS.includes(p.role) ? 204 : 403);
    expect((await r.delete('/api/tax/losses/2024')).status(), p.name).toBe(
      IMPORTERS.includes(p.role) ? 204 : 403,
    );
  }
  expect((await (await ola.page.request.get('/api/tax/pit38/2026')).json()).manualLosses).toHaveLength(1);
  for (const p of [ola, ...others]) await p.page.close();
});

test('a mailbox and PDF passwords are personal, also inside the household', async () => {
  const imap = new FakeImap();
  const port = await imap.start();
  const ola = people.find((p) => p.name === 'Ola')!;
  const box = {
    host: '127.0.0.1',
    port,
    tls: false,
    username: 'ola@example.com',
    password: 'haslo-aplikacji',
    folder: 'INBOX',
    senders: ['bank.example'],
  };
  expect((await ola.page.request.put('/api/mail/mailbox', { data: box })).status()).toBe(200);
  imap.add(writeMail({ from: 'news@bank.example', subject: 'Newsletter domowy' }));
  expect((await ola.page.request.post('/api/mail/check')).status()).toBe(200);
  const added = await ola.page.request.post('/api/mail/passwords', {
    data: { name: 'Bank domowy', password: 'pdf-1' },
  });
  const { id } = await added.json();
  for (const p of people.filter((x) => x !== ola)) {
    const r = p.page.request;
    expect((await (await r.get('/api/mail')).json()).mailbox, p.name).toBeNull();
    expect((await (await r.get('/api/mail/messages')).json()).total, p.name).toBe(0);
    expect(await (await r.get('/api/mail/passwords')).json(), p.name).toEqual([]);
    expect((await r.delete(`/api/mail/passwords/${id}`)).status(), p.name).toBe(
      p.role === 'viewer' || p.role === 'child' ? 403 : 404,
    );
  }
  expect((await (await ola.page.request.get('/api/mail/messages')).json()).total).toBe(1);
  await ola.page.request.delete('/api/mail/mailbox');
  await imap.stop();
});
