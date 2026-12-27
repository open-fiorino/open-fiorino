import { randomUUID } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { joinHousehold, setLevel, share, signUp, sql, upload, xtbFile } from './helpers';

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-01-02T08:00:00', 20000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -6000, 'OPEN BUY 60 @ 100.00'],
  ['Stock purchase', 'ETFW.PL', '2024-01-02T10:00:00', -9000, 'OPEN BUY 90 @ 100.00'],
];

async function settled(request: APIRequestContext) {
  await expect
    .poll(async () => (await (await request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

/** Width and height from the header of a PNG file. */
const sizeOf = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

async function openWindow(page: Page) {
  await page.goto('/investments/assets?view=mix');
  await page.getByRole('button', { name: 'Udostępnij skład portfela' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: skład portfela' });
  await expect(dialog.getByRole('img', { name: /^Skład portfela w procentach/ })).toBeVisible();
  return dialog;
}

test('the icon on the mix opens the window and the picture reaches the share sheet @phone', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: unknown[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: (d: ShareData) => !!d.files?.length });
    Object.defineProperty(navigator, 'share', {
      value: async (d: ShareData) => {
        const f = d.files![0]!;
        w.shared.push({
          name: f.name,
          type: f.type,
          bytes: [...new Uint8Array(await f.arrayBuffer()).slice(0, 24)],
        });
      },
    });
  });
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page.request);

  const dialog = await openWindow(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const shared = async () =>
    (
      await page.evaluate(
        () => (window as unknown as { shared: { name: string; type: string; bytes: number[] }[] }).shared,
      )
    ).map((f) => ({ ...f, size: sizeOf(Buffer.from(f.bytes)) }));

  await dialog.getByRole('button', { name: 'Udostępnij', exact: true }).click();
  await expect.poll(async () => (await shared()).length).toBe(1);
  expect((await shared())[0]).toMatchObject({
    name: 'sklad-portfela.png',
    type: 'image/png',
    size: [1080, 1350],
  });

  await dialog.locator('summary', { hasText: 'Wygląd' }).click();
  await dialog.getByRole('button', { name: 'Relacja' }).click();
  await dialog.getByRole('button', { name: 'Jasne' }).click();
  await dialog.getByRole('button', { name: 'Same klasy' }).click();
  // A tall PNG is encoded again after every change; on a busy machine that takes more than 5 s.
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled({
    timeout: 20_000,
  });
  await dialog.getByRole('button', { name: 'Udostępnij', exact: true }).click();
  await expect.poll(async () => (await shared()).length).toBe(2);
  expect((await shared())[1]!.size).toEqual([1080, 1920]);

  expect(requests).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('without a share sheet the picture is downloaded, and the text can be copied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: undefined });
    const w = window as unknown as { copied: string[] };
    w.copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void w.copied.push(t) },
    });
  });
  await signUp(page);
  await page.request.patch('/api/auth/me', { data: { name: 'Konstancja Maria' } });
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await page.request.put('/api/investments/plan', { data: { stock: 40, fund: 50, bond: 0, cash: 10 } });
  await settled(page.request);

  const dialog = await openWindow(page);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Udostępnij', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('sklad-portfela.png');
  expect(
    sizeOf(Buffer.from(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c)))),
  ).toEqual([1080, 1350]);
  await expect(dialog.getByText('Obraz jest w pobranych plikach.')).toBeVisible();

  await dialog.getByRole('button', { name: 'Kopiuj jako tekst' }).click();
  await expect(dialog.getByText(/^Skopiowane/)).toBeVisible();
  const [text] = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  expect(text).toMatch(/^Akcje: \d+% \(plan 40%\)$/m);
  expect(text).toMatch(/^Fundusze: \d+% \(plan 50%\)$/m);
  expect(text).toContain('Pozycje:');
  expect(text).toMatch(/^- AAA\.WA \(test\) \(AAA\): 30%$/m);
  expect(text).not.toMatch(/zł|PLN \d|\d \d{3}|Konstancja|1000001/);
});

test('a refused clipboard shows the text selected', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('no')) },
    });
  });
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page.request);
  const dialog = await openWindow(page);
  await dialog.getByRole('button', { name: 'Kopiuj jako tekst' }).click();
  await expect(dialog.getByText(/Tekst jest zaznaczony/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString() ?? '')).toContain('Pozycje:');
});

interface Person {
  page: Page;
  id: number;
  householdId: number;
}
async function person(browser: Browser, name: string): Promise<Person> {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, id: me.id, householdId: me.householdId };
}
const account = async (request: APIRequestContext, symbol: string, number: string) =>
  (
    await (
      await upload(
        request,
        xtbFile([['Stock purchase', symbol, '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']], number),
      )
    ).json()
  ).accountId as number;

test('the card covers own accounts until the others are switched on, and never hidden ones', async ({
  browser,
}) => {
  const ola = await person(browser, 'Ola');
  const jan = await person(browser, 'Jan');
  const ewa = await person(browser, 'Ewa');
  await joinHousehold(jan.page, ola.householdId, 'owner');
  await joinHousehold(ewa.page, ola.householdId, 'owner');
  await account(ola.page.request, 'AAA.PL', '1000001');
  await account(jan.page.request, 'BBB.PL', '2000001');
  await share('broker', await account(jan.page.request, 'CCC.PL', '2000002'));
  await setLevel(ola.id, 'broker', await account(jan.page.request, 'DDD.PL', '2000003'), 'hidden');
  for (const p of [ola, jan, ewa]) await settled(p.page.request);

  const card = async (p: Person, all: boolean) =>
    (await (await p.page.request.get(`/api/investments/mix/card${all ? '?all=1' : ''}`)).json()) as {
      covers: string;
      more: boolean;
      positions: { symbol: string }[];
    };
  const symbols = (c: { positions: { symbol: string }[] }) => c.positions.map((p) => p.symbol).sort();

  const own = await card(ola, false);
  expect([own.covers, own.more, symbols(own)]).toEqual(['own', true, ['AAA.PL']]);
  const all = await card(ola, true);
  expect([all.covers, symbols(all)]).toEqual(['all', ['AAA.PL', 'BBB.PL', 'CCC.PL']]);
  expect(JSON.stringify(all)).not.toMatch(/Ola|Jan|Ewa|1000001|2000001|value|amount/);
  const names = (
    await sql<{ name: string }>('SELECT name FROM broker_accounts WHERE household_id = $1', [ola.householdId])
  ).map((a) => a.name);
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(JSON.stringify(all)).not.toContain(name);

  const fallback = await card(ewa, false);
  expect([fallback.covers, fallback.more, symbols(fallback)]).toEqual(['shared', true, ['CCC.PL']]);

  const dialog = await openWindow(ewa.page);
  await expect(
    dialog.getByText('Nie masz własnych inwestycji, więc karta pokazuje konta wspólne.'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Wszystkie widoczne' }).click();
  await expect(dialog.getByText('Nie masz własnych inwestycji')).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Kopiuj jako tekst' })).toBeVisible();
  for (const p of [ola, jan, ewa]) await p.page.close();
});
