import { expect, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const LONG =
  'historia_rachunku_przykladowego_z_bardzo_dluga_nazwa_2023-12-21_2026-12-23_wszystkie_operacje.csv';

test('a long name of a file and dates stay in one line of the list @phone', async ({ page, isMobile }) => {
  await signUp(page);
  const rows: Parameters<typeof mbankFile>[0] = [
    ['2026-12-05', 'Zakupy', 'Sklep', -10],
    ['2024-10-21', 'Zakupy', 'Sklep', -12],
  ];
  await uploadBank(page.request, mbankFile(rows, undefined, LONG));
  await uploadBank(page.request, mbankFile(rows, undefined, 'krotka.csv'));
  await page.goto('/import');
  const [first, second] = [page.getByRole('row').nth(1), page.getByRole('row').nth(2)];
  await expect(page.getByText(LONG)).toBeVisible();
  await noSidewaysScroll(page);
  if ((page.viewportSize()?.width ?? 0) < 761 || isMobile) return;
  for (const width of [1280, 1000, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const [a, b] = [(await first.boundingBox())!.height, (await second.boundingBox())!.height];
    expect(Math.abs(a - b), `${width}`).toBeLessThan(1);
    expect(a, `${width}`).toBeLessThan(64);
  }
  await expect(page.getByTitle(LONG)).toBeVisible();
});

test('a reader without Polish sees days in the order of their region', async ({ browser }) => {
  const page = await (await browser.newContext({ locale: 'en-GB' })).newPage();
  await signUp(page);
  // Only a saved choice gives Polish texts to an English browser.
  await page.request.patch('/api/auth/me', { data: { language: 'pl' } });
  await uploadBank(page.request, mbankFile([['2026-12-05', 'Zakupy', 'Sklep', -10]]));
  await page.goto('/import');
  await expect(page.getByRole('row').nth(1)).toContainText('05/12/2026');
});
