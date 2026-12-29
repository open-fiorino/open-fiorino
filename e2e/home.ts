import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import type { Table } from '../apps/api/src/testing/access-map';
import { apiToken, inYears, mbankFile, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

export type Ids = Record<Table, number>;

/** Sends a request that has to work and gives its answer. */
export async function call<T>(
  request: APIRequestContext,
  method: string,
  path: string,
  data?: unknown,
): Promise<T> {
  const r = await request.fetch(path, { method, ...(method === 'GET' ? {} : { data: data ?? {} }) });
  const text = await r.text();
  expect(r.ok(), `${method} ${path}: ${text}`).toBe(true);
  return (text ? JSON.parse(text) : undefined) as T;
}

/** The newest row of each table that belongs to a person (`$1`) or their home (`$2`). */
const OWN: Record<Table, string> = {
  api_tokens: 'user_id = $1',
  bank_accounts: 'household_id = $2',
  bank_connection_accounts: 'connection_id IN (SELECT id FROM bank_connections WHERE user_id = $1)',
  bank_connections: 'user_id = $1',
  bank_tx: 'amount < 0 AND account_id IN (SELECT id FROM bank_accounts WHERE household_id = $2)',
  bills: 'household_id = $2',
  broker_accounts: 'household_id = $2',
  broker_ops: "source = 'manual' AND account_id IN (SELECT id FROM broker_accounts WHERE household_id = $2)",
  businesses: 'household_id = $2',
  categories: 'household_id = $2',
  category_rules: 'household_id = $2',
  envelope_moves: 'household_id = $2',
  envelopes: 'household_id = $2',
  imports: 'household_id = $2',
  instruments:
    'id IN (SELECT o.instrument_id FROM broker_ops o WHERE o.account_id = (SELECT max(id) FROM broker_accounts WHERE household_id = $2))',
  invites: 'household_id = $2',
  jars: 'household_id = $2',
  leases: 'business_id IN (SELECT id FROM businesses WHERE household_id = $2)',
  loan_events: 'loan_id IN (SELECT id FROM loans WHERE household_id = $2)',
  loans: 'household_id = $2',
  pdf_passwords: 'user_id = $1',
  price_alerts: 'user_id = $1',
  reminders: 'user_id = $1',
  sessions: 'user_id = $1',
  things: 'household_id = $2',
  deposits: 'household_id = $2',
  users: 'id = $1',
};

/**
 * A home with a row in every table of the access map. Every text a person could write holds `mark` and one amount is
 * `amount`, so a test can look for them in answers to other people.
 */
export async function seedHome(page: Page, mark = 'Przykład', amount = 1000): Promise<Ids> {
  const me = await fillHome(page, mark, amount);
  // A consent at a bank needs HTTPS and a provider, so it is put straight into the database.
  await sql(
    `WITH k AS (INSERT INTO bank_sync_keys (user_id, app_id, key_secret) VALUES ($1, $2, 'x') RETURNING user_id),
          c AS (INSERT INTO bank_connections (user_id, bank, country, session_secret, valid_until)
                SELECT user_id, $3, 'PL', 'x', now() - interval '1 day' FROM k RETURNING id)
     INSERT INTO bank_connection_accounts (connection_id, provider_hash, name, currency, kind, uid_secret)
     SELECT id, 'x', $4, 'PLN', 'CACC', 'x' FROM c`,
    [me.id, randomUUID(), `${mark} bank internetowy`, `${mark} konto w banku`],
  );
  const ids = {} as Ids;
  for (const [table, own] of Object.entries(OWN) as [Table, string][]) {
    const [row] = await sql<{ id: string | null }>(
      `SELECT max(id) AS id FROM ${table} WHERE ($1::bigint, $2::bigint) IS NOT NULL AND ${own}`,
      [me.id, me.householdId],
    );
    expect(row.id, `nothing in ${table}`).not.toBeNull();
    ids[table] = Number(row.id);
  }
  return ids;
}

/** The home alone, on any server, without the ids of its rows. */
export async function fillHome(page: Page, mark = 'Przykład', amount = 1000) {
  await signUp(page);
  const r = page.request;
  await call(r, 'PATCH', '/api/auth/me', { name: `${mark} Ola`, household: `${mark} dom` });
  const me = await call<{ id: number; householdId: number }>(r, 'GET', '/api/auth/me');
  const file = xtbFile([
    ['deposit', null, '2024-01-02', amount, `${mark} wpłata`],
    ['Stock purchase', 'CDR.PL', '2024-01-03', -100, 'OPEN BUY 1 @ 100'],
  ]);
  const broker = await (await upload(r, { ...file, name: `${mark}-makler.xlsx` })).json();
  await call(r, 'PATCH', `/api/investments/accounts/${broker.accountId}`, { name: `${mark} rachunek` });
  await call(r, 'POST', '/api/investments/operations', {
    accountId: broker.accountId,
    items: [{ type: 'deposit', date: '2024-01-05', amount: 5 }],
  });
  // A name of a share read from a file, for a share everyone may hold.
  const bossa = `data;tytuł operacji;papier;isin;ilość;cena;kwota\n05.01.2026;Kupno;${mark} spółka;PLPKN0000018;10;50,00;-500,00\n`;
  await r.post('/api/imports/broker', {
    multipart: { file: { name: 'historia.csv', mimeType: 'text/csv', buffer: Buffer.from(bossa) } },
  });

  const { holdings } = await call<{ holdings: { symbol: string; instrumentId: number }[] }>(
    r,
    'GET',
    '/api/investments/portfolio',
  );
  await call(
    r,
    'POST',
    `/api/investments/instruments/${holdings.find((h) => h.symbol === 'CDR.PL')!.instrumentId}/alerts`,
    { direction: 'above', price: 54_321 },
  );

  const statement = mbankFile(
    [
      ['2026-12-05', 'Wypłata', 'Firma Przykład', 3000],
      ['2024-02-01', `${mark} zakupy`, `${mark} sklep`, -20],
    ],
    undefined,
    `${mark}-bank.csv`,
  );
  const bank = await (await uploadBank(r, statement)).json();
  await call(r, 'PATCH', `/api/bank/accounts/${bank.accountId}`, {
    name: `${mark} konto`,
    balance: amount,
    balanceDate: '2026-12-01',
  });
  const category = await call<{ id: number }>(r, 'POST', '/api/bank/categories', {
    name: `${mark} kategoria`,
  });
  const tx = await call<{ items: { id: number }[] }>(r, 'GET', '/api/bank/transactions?kind=expense');
  await call(r, 'PATCH', `/api/bank/transactions/${tx.items[0].id}`, {
    categoryId: category.id,
    rule: `${mark} sklep`,
    note: `${mark} notatka`,
    tags: [`${mark} znacznik`.slice(0, 20)],
  });
  await apiToken(r);
  const loan = await call<{ id: number }>(r, 'POST', '/api/loans', {
    name: `${mark} kredyt`,
    bank: `${mark} bank`,
    amount: 1000,
    firstDue: '2024-01-15',
    months: 12,
    rate: 5,
    kind: 'equal',
  });
  await call(r, 'POST', `/api/loans/${loan.id}/events`, { type: 'rate', date: '2024-06-01', rate: 6 });
  await call(r, 'POST', '/api/things', {
    kind: 'home',
    name: `${mark} mieszkanie`,
    boughtOn: '2023-12-15',
    price: amount,
    owner: me.id,
    loanId: loan.id,
    values: [{ date: '2024-06-01', value: amount }],
  });
  await call(r, 'POST', '/api/deposits', {
    bank: `${mark} bank lokaty`,
    amount,
    rate: 5,
    startOn: '2024-01-15',
    months: 12,
    capitalization: 'end',
    owner: me.id,
  });
  // The category of that name becomes the envelope.
  const envelope = await call<{ id: number }>(r, 'POST', '/api/envelopes', {
    month: '2026-12',
    name: `${mark} kategoria`,
    amount: 100,
  });
  await call(r, 'POST', '/api/envelopes/moves', {
    month: '2026-12',
    from: {},
    to: { envelope: envelope.id },
    amount: 90,
  });
  await call(r, 'POST', '/api/savings/jars', {
    name: `${mark} słoik`,
    target: 1000,
    monthly: 100,
    due: inYears(1),
  });
  await call(r, 'POST', '/api/bills', {
    name: `${mark} prąd`,
    amount: 100,
    cycle: 'monthly',
    anchor: '2026-12-28',
  });
  const firm = await call<{ id: number }>(r, 'POST', '/api/businesses', {
    name: `${mark} firma`,
    accountId: null,
    tax: 'linear',
    zus: 'full',
    vat: 'monthly',
  });
  await call(r, 'POST', `/api/businesses/${firm.id}/leases`, {
    name: `${mark} auto`,
    lessor: `${mark} leasing`,
    firstDue: '2025-06-15',
    months: 36,
    installment: 1000,
  });
  await call(r, 'POST', '/api/reminders', { title: `${mark} przypomnienie`, day: '2026-12-01' });
  await call(r, 'POST', '/api/mail/passwords', { name: `${mark} hasło`, password: 'pdf-password' });
  await call(r, 'PATCH', '/api/profile', { nickname: `${mark} pseudonim` });
  await call(r, 'POST', '/api/household/invites', {
    email: `${mark.toLowerCase().replace(/\W/g, '')}-${randomUUID()}@example.com`,
    role: 'viewer',
  });
  return me;
}
