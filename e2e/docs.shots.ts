import { readFileSync, writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

async function seed(page: Page): Promise<void> {
  const r = await page.request.post('/api/auth/register', {
    data: { email: `ola-${Date.now()}@example.com`, password: 'correct-horse', name: 'Ola' },
  });
  expect(r.ok()).toBe(true);
  await page.request.patch('/api/auth/me', { data: { household: 'Dom Oli' } });
  const xtb = await page.request.post('/api/imports/broker', {
    multipart: {
      file: {
        name: 'xtb-sample.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: readFileSync('integrations/xtb/examples/cash.xlsx'),
      },
    },
  });
  expect(xtb.ok()).toBe(true);
}

/** Playwright writes PNG or JPEG; the browser's own encoder makes a much smaller WebP. */
async function save(page: Page, path: string, png: Buffer) {
  const webp = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      return canvas.toDataURL('image/webp', 0.86).split(',')[1];
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
  writeFileSync(path, Buffer.from(webp, 'base64'));
}

test('the chart in the readme', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page);
  // Past prices come from the real source.
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing, {
      timeout: 90_000,
    })
    .toBe(false);
  await page.goto('/investments');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  const chart = page.locator('main ui-card', { has: page.locator('ui-time-chart') }).first();
  await save(page, 'docs/chart.webp', await chart.screenshot());
});
