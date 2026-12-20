import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import type { Table } from '../apps/api/src/testing/access-map';
import { apiToken, mbankFile, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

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
  app_invites: 'created_by = $1',
  bank_accounts: 'household_id = $2',
  bank_tx: 'amount < 0 AND account_id IN (SELECT id FROM bank_accounts WHERE household_id = $2)',
  bills: 'household_id = $2',
  broker_accounts: 'household_id = $2',
  broker_ops: "source = 'manual' AND account_id IN (SELECT id FROM broker_accounts WHERE household_id = $2)",
  businesses: 'household_id = $2',
  categories: 'household_id = $2',
  category_rules: 'household_id = $2',
  chat_threads: 'user_id = $1',
  envelope_next_undo: 'household_id = $2',
  envelopes: 'household_id = $2 AND NOT buffer',
  feedback: 'user_id = $1',
  imports: 'household_id = $2',
  instruments:
    'id IN (SELECT o.instrument_id FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id WHERE a.household_id = $2)',
  invites: 'household_id = $2',
  jars: 'household_id = $2',
  leases: 'business_id IN (SELECT id FROM businesses WHERE household_id = $2)',
  loan_events: 'loan_id IN (SELECT id FROM loans WHERE household_id = $2)',
  loans: 'household_id = $2',
  pdf_passwords: 'user_id = $1',
  price_alerts: 'user_id = $1',
  reminders: 'user_id = $1',
  sessions: 'user_id = $1',
  users: 'id = $1',
};

/**
 * A home with a row in every table of the access map. Every text a person could write holds `mark` and one amount is
 * `amount`, so a test can look for them in answers to other people.
 */
export async function seedHome(page: Page, mark = 'Przykład', amount = 1000): Promise<Ids> {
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
  await call(r, 'POST', '/api/envelopes', {
    month: '2026-12',
    name: 'Bufor',
    group: 'fixed',
    plan: 500,
    buffer: true,
  });
  await call(r, 'POST', '/api/envelopes', {
    month: '2026-12',
    name: `${mark} koperta`,
    group: 'fixed',
    plan: 100,
    categoryIds: [category.id],
  });
  const month = await call<{ envelopes: { id: number; name: string }[] }>(
    r,
    'GET',
    '/api/envelopes?month=2026-12',
  );
  const plans = month.envelopes.filter((e) => e.name !== 'Bufor').map((e) => ({ id: e.id, plan: 90 }));
  await call(r, 'POST', '/api/envelopes/next', { month: '2026-12', plans, rest: 'keep' });
  await call(r, 'POST', '/api/savings/jars', {
    name: `${mark} słoik`,
    target: 1000,
    monthly: 100,
    due: '2027-06',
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
  await call(r, 'POST', '/api/feedback', { kind: 'idea', title: `${mark} pomysł`, public: false });
  await call(r, 'POST', '/api/mail/passwords', { name: `${mark} hasło`, password: 'pdf-password' });
  await call(r, 'POST', '/api/profile/invites');
  await call(r, 'PATCH', '/api/profile', { nickname: `${mark} pseudonim` });
  await call(r, 'POST', '/api/household/invites', {
    email: `${mark.toLowerCase().replace(/\W/g, '')}-${randomUUID()}@example.com`,
    role: 'viewer',
  });
  await call(r, 'POST', '/api/chat/consent');
  await call(r, 'POST', '/api/chat/ask', { question: `Ile wydałem w ${mark} pytanie?` });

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
