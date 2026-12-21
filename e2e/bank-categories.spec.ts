import { type APIRequestContext, expect, test } from '@playwright/test';
import { joinHousehold, signUp, sql } from './helpers';

const csv = (name: string, lines: string[]) => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from(lines.join('\n') + '\n'),
});
const MBANK = csv('lista.csv', [
  'mBank S.A. Bankowość Detaliczna;',
  '#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;',
  ...[
    ['Dystrybutor 7', 'Paliwo', '-50,00'],
    ['LIDL 12', 'Paliwo', '-40,00'],
    ['Nieznane miejsce', 'Zakupy', '-30,00'],
    ['Nieznana sprawa', 'Nieistotne', '-20,00'],
    ['Oddana pensja', 'Wynagrodzenie', '-10,00'],
  ].map(
    ([what, category, amount]) => `2026-12-03;"${what}";"eKonto 1111 ... 0001";"${category}";${amount} PLN;;`,
  ),
]);
const PEKAO = csv('historia.csv', [
  'Data księgowania;Data waluty;Nadawca / Odbiorca;Adres nadawcy / odbiorcy;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Numer referencyjny;Typ operacji;Kategoria',
  "03.12.2026;03.12.2026;NIEZNANY PUNKT;;'11124000000000000000000001;;Karta;-18,50;PLN;'C01;TRANSAKCJA;Transport",
]);
const send = async (r: APIRequestContext, file: typeof MBANK) =>
  (await r.post('/api/bank/import', { multipart: { file } })).json();
const categories = async (r: APIRequestContext) => {
  const { items } = await (await r.get('/api/bank/transactions')).json();
  return Object.fromEntries(
    items.map((t: { description: string; category: string; categoryBy: string }) => [
      t.description,
      [t.category, t.categoryBy],
    ]),
  );
};

test('the category of the bank fills in only what nothing else knows', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  expect(await send(r, MBANK)).toMatchObject({ rowsNew: 5 });
  expect(await send(r, PEKAO)).toMatchObject({ rowsNew: 1 });
  expect(await categories(r)).toEqual({
    'Dystrybutor 7': ['Transport', 'bank'],
    'LIDL 12': ['Jedzenie i zakupy', 'company'],
    'Nieznane miejsce': [null, null],
    'Nieznana sprawa': [null, null],
    'Oddana pensja': [null, null],
    Karta: ['Transport', 'bank'],
  });
  // As if imported before the update: the same file adds nothing.
  await sql(
    `UPDATE bank_tx SET bank_category = '' WHERE account_id IN (SELECT id FROM bank_accounts WHERE user_id = $1)`,
    [(await (await r.get('/api/auth/me')).json()).id],
  );
  expect(await send(r, MBANK)).toMatchObject({ rowsNew: 0, rowsDup: 5 });
});

test('the words of the bank are in the download, but not those of a purchase hidden from the person', async ({
  browser,
}) => {
  const [ola, jan] = [
    await (await browser.newContext()).newPage(),
    await (await browser.newContext()).newPage(),
  ];
  await signUp(ola);
  await signUp(jan);
  const home = (await (await ola.request.get('/api/auth/me')).json()).householdId;
  const janId = await joinHousehold(jan, home, 'owner');
  await send(ola.request, MBANK);
  const { items } = await (await ola.request.get('/api/bank/transactions?q=dystrybutor')).json();
  const hide = await ola.request.put(`/api/bank/transactions/${items[0].id}/privacy`, {
    data: { hiddenFrom: [janId], until: null },
  });
  expect(hide.ok()).toBe(true);
  const words = async (r: APIRequestContext) => {
    const all = JSON.parse(await (await r.get('/api/account/export')).text());
    const text = JSON.stringify(all);
    return [...text.matchAll(/"bank_category":\s*"([^"]+)"/g)].map((m) => m[1]!).sort();
  };
  expect(await words(ola.request)).toEqual(['Nieistotne', 'Paliwo', 'Paliwo', 'Wynagrodzenie', 'Zakupy']);
  expect(await words(jan.request)).toEqual(['Nieistotne', 'Paliwo', 'Wynagrodzenie', 'Zakupy']);
});
