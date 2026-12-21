import { readFileSync, writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { mbankFile, startEnvelopes, uploadBank } from './helpers';

const OUT = 'apps/web/public/pictures';

const day = (monthsBack: number, d: number) => {
  const t = new Date();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() - monthsBack);
  return `${t.toISOString().slice(0, 8)}${String(d).padStart(2, '0')}`;
};

/** Four months of an invented household account. */
function statement() {
  const rows: Parameters<typeof mbankFile>[0] = [];
  for (const m of [3, 2, 1, 0]) {
    const k = m ? 1 : 0.5;
    rows.push(
      [day(m, 18), 'BIEDRONKA 1234', '', -(380 + m * 40) * k],
      [day(m, 15), 'ORLEN STACJA 12', '', -(230 + m * 10) * k],
      [day(m, 11), 'LIDL 22', '', -(210 + m * 25) * k],
      [day(m, 12), 'IKEA', '', -(340 + m * 20) * k],
      [day(m, 13), 'KINO HELIOS', '', -(120 + m * 10) * k],
      [day(m, 14), 'SMYK 3', '', -(190 + m * 15) * k],
      [day(m, 8), 'KFC Centrum', '', -(84 + m * 6) * k],
      [day(m, 5), 'Apteka Przykład', '', -(46 + m * 3) * k],
      [day(m, 3), 'NETFLIX.COM', '', -60],
      [day(m, 2), 'Czynsz', 'Spółdzielnia Przykład', -780],
      [day(m, 1), 'Wynagrodzenie', 'Firma Przykład', 8400],
    );
  }
  return mbankFile(rows.filter(([d]) => d <= new Date().toISOString().slice(0, 10)));
}

async function seed(page: Page): Promise<number> {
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
  expect((await uploadBank(page.request, statement())).ok()).toBe(true);
  const month = new Date().toISOString().slice(0, 7);
  await startEnvelopes(page.request, month);
  const { id: accountId } = (await (await page.request.get('/api/bank/accounts')).json())[0];
  await page.request.patch(`/api/bank/accounts/${accountId}`, {
    data: { balance: 14_321, balanceDate: new Date().toISOString().slice(0, 10) },
  });
  for (const [name, amount, d, varies] of [
    ['Czynsz', 780, 2, false],
    ['Netflix', 60, 3, false],
    ['Prąd', 210, 28, true],
  ] as const) {
    const bill = await page.request.post('/api/bills', {
      data: { name, kind: 'payment', amount, cycle: 'monthly', anchor: day(0, d), accountId, varies },
    });
    expect(bill.ok(), await bill.text()).toBe(true);
  }
  for (const jar of [
    { name: 'Wakacje', target: 6000, initial: 2900, monthly: 600 },
    { name: 'Poduszka finansowa', target: 30_000, initial: 11_600, monthly: 800 },
    { name: 'Na niespodzianki', initial: 600, monthly: 200 },
  ])
    expect((await page.request.post('/api/savings/jars', { data: jar })).ok()).toBe(true);
  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Mieszkanie',
      bank: 'Bank Przykład',
      amount: 420_000,
      firstDue: '2021-03-15',
      months: 300,
      rate: 6.8,
      kind: 'equal',
    },
  });
  expect(loan.ok()).toBe(true);
  return (await loan.json()).id;
}

/** Playwright writes PNG or JPEG; the browser's own encoder makes a much smaller WebP. */
async function save(page: Page, name: string, png: Buffer, dir = OUT) {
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
  writeFileSync(`${dir}/${name}.webp`, Buffer.from(webp, 'base64'));
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
}

test('pictures for the welcome page', async ({ page }) => {
  test.setTimeout(120_000);
  const loan = await seed(page);
  // Past prices come from the real source.
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing, {
      timeout: 90_000,
    })
    .toBe(false);

  // Sums say more here than the first news of badges.
  await page.request.get('/api/badges');
  await open(page, '/dashboard');
  await save(page, 'dashboard', await page.screenshot());

  await open(page, '/envelopes');
  await save(page, 'envelopes', await page.locator('main').screenshot());

  await open(page, '/investments');
  const chart = await page
    .locator('main ui-card', { has: page.locator('ui-time-chart') })
    .first()
    .screenshot();
  await save(page, 'investments', chart);
  await save(page, 'chart', chart, 'docs');

  await open(page, `/loans/${loan}`);
  const top = await page.locator('main').boundingBox();
  const balance = await page.locator('main ui-card').nth(1).boundingBox();
  await save(
    page,
    'loan',
    await page.screenshot({
      fullPage: true,
      clip: { x: top!.x, y: top!.y, width: top!.width, height: balance!.y + balance!.height - top!.y + 24 },
    }),
  );
});
