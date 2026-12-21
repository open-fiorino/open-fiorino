import { expect, test } from '@playwright/test';
import { mbankFile, signUp, uploadBank } from './helpers';

test.use({ viewport: { width: 390, height: 844 } });

test('the two buttons of a proposed payment stand apart', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile(['2026-12-05', '2026-11-05', '2026-10-05'].map((d) => [d, 'SIŁOWNIA PRZYKŁAD', '', -99])),
  );
  await page.clock.setFixedTime('2026-12-20T12:00:00Z');
  await page.goto('/bills/regular');
  const proposal = page.locator('app-bill-proposal').first();
  const accept = (await proposal.getByRole('button', { name: 'Zatwierdź' }).boundingBox())!;
  const reject = (await proposal.getByRole('button', { name: 'Odrzuć' }).boundingBox())!;
  expect(reject.x - accept.x - accept.width).toBeGreaterThanOrEqual(8);
});

test('twenty-five badges take at most five screens of a phone', async ({ page }) => {
  await signUp(page);
  await page.route(/\/api\/badges(\?|$)/, async (route) => {
    const answer = await route.fetch();
    const d = await answer.json();
    d.badges.forEach((b: { levels: (string | null)[] }, i: number) => {
      b.levels = b.levels.map((_, k) => (i < 25 && k === 0 ? '2026-12-01' : null));
    });
    await route.fulfill({ response: answer, json: d });
  });
  await page.goto('/badges');
  await expect(page.locator('.badges li')).toHaveCount(25);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height).toBeLessThanOrEqual(5 * 844);
  await expect(page.getByRole('button', { name: /^Pokaż do zdobycia/ }).first()).toBeVisible();
});

test('one sentence at sign-in, an example that is no value, and the same word in the legend', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(page.getByText('Twoje dane zostają na tym serwerze.', { exact: true })).toBeVisible();
  await expect(page.getByText('Na zewnątrz wysyłamy')).toHaveCount(0);

  await signUp(page);
  await page.goto('/loans/new');
  const name = page.getByLabel('Nazwa');
  await expect(name).toHaveValue('');
  await expect(name).toHaveAttribute('placeholder', /^np\. /);
  await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 100_000, firstDue: '2026-01-15', months: 120, rate: 7, kind: 'equal' },
  });
  const [loan] = await (await page.request.get('/api/loans')).json();
  await page.goto(`/loans/${loan.id}?view=calculators`);
  await expect(page.locator('ui-legend').filter({ hasText: 'Nadpłata' })).toContainText('Odkładanie');
});
