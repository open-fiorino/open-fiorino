import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { importBrokerFile, signUp, upload, xtbFile } from './helpers';

const SAMPLE = {
  name: 'bossa-sample.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('integrations/bossa/examples/financial-columns.csv'),
};

/** A Bossa cash history with one purchase; no ISIN column when `isin` is null. */
const bossa = (label: string, isin: string | null) => ({
  name: 'historia.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    isin
      ? `data;tytuł operacji;papier;isin;ilość;cena;kwota\n05.01.2026;Kupno;${label};${isin};10;50,00;-500,00\n`
      : `data;tytuł operacji;papier;ilość;cena;kwota\n05.01.2026;Kupno;${label};10;50,00;-500,00\n`,
  ),
});

type Holding = { instrumentId: number; symbol: string; priceSymbol: string | null; priceSource: string };

async function holdings(page: Page): Promise<Holding[]> {
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  return (await (await page.request.get('/api/investments/portfolio')).json()).holdings;
}

const importFile = (page: Page, file: ReturnType<typeof bossa>) =>
  page.request.post('/api/imports/broker', { multipart: { file } });

test('a Bossa file with a name and an ISIN gets the ticker with prices, shared with XTB @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  await importBrokerFile(page, SAMPLE);
  await expect(page.getByText(/Dodane: 7\soperacji/)).toBeVisible();
  expect(
    (
      await upload(
        page.request,
        xtbFile([['Stock purchase', 'PKN.PL', '2026-02-02T10:00:00', -600, 'OPEN BUY 10 @ 60.00']]),
      )
    ).ok(),
  ).toBe(true);

  const [h, ...rest] = await holdings(page);
  expect(rest).toEqual([]);
  expect(h).toMatchObject({ symbol: 'PKN.PL', priceSource: 'market', quantity: 20 });
  await page.goto('/investments/assets');
  const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Nazwa' }) });
  const row = table.getByRole('row', { name: /ORLEN/ });
  await expect(row).toBeVisible();
  await expect(row.getByText('bez notowań')).toHaveCount(0);
});

test('an unknown ISIN does not stop the import', async ({ page }) => {
  await signUp(page);
  const res = await importFile(page, bossa('NIEZNANA', 'PLNIEZN00014'));
  expect(await res.json()).toMatchObject({ rowsNew: 1 });
  expect((await holdings(page)).map((h) => h.symbol)).toEqual(['NIEZNANA.PL']);
});

test('a price source set by hand stays after the file comes again with an ISIN', async ({ page }) => {
  await signUp(page);
  await importFile(page, bossa('KGHM', null));
  const [before] = await holdings(page);
  expect(before.symbol).toBe('KGHM.PL');
  const set = await page.request.patch(`/api/investments/instruments/${before.instrumentId}`, {
    data: { priceSymbol: 'KGH.WA' },
  });
  expect(set.ok()).toBe(true);

  expect(await (await importFile(page, bossa('KGHM', 'PLKGHM000017'))).json()).toMatchObject({ rowsNew: 0 });
  const after = await holdings(page);
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ symbol: 'KGHM.PL', priceSymbol: 'KGH.WA' });
});

test('without a manual source the file with an ISIN moves earlier operations to the ticker', async ({
  page,
}) => {
  await signUp(page);
  await importFile(page, bossa('PZU SA', null));
  expect((await holdings(page)).map((h) => h.symbol)).toEqual(['PZUSA.PL']);
  await importFile(page, bossa('PZU SA', 'PLPZU0000011'));
  expect((await holdings(page)).map((h) => h.symbol)).toEqual(['PZU.PL']);
});
