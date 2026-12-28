import { expect, type Locator, type Page, test } from '@playwright/test';
import { shiftMonth } from '../apps/api/src/common/dates';
import { contrasts } from './contrast.helpers';
import { mbankFile, signUp, startEnvelopes, uploadBank } from './helpers';

/** How envelopes look: the grey flap, size, the states of a tile, one colour everywhere, contrast and motion. */

const NOW = new Date().toISOString().slice(0, 7);
const ERR = 'rgb(186, 29, 39)';
const WHITE = 'rgb(255, 255, 255)';
const FLAP = 'rgb(230, 236, 245)';

/** Three months to average and the present one, where fuel goes over its amount. */
const ROWS = [-3, -2, -1, 0].flatMap((back) => {
  const m = shiftMonth(NOW, back);
  return [
    [`${m}-01`, 'Wynagrodzenie', 'Firma Przykład', 7200],
    [`${m}-01`, 'BIEDRONKA 12', '', -900],
    [`${m}-01`, 'ORLEN 7', '', back ? -250 : -290],
    [`${m}-01`, 'Pracownia Mak', '', -120],
  ];
}) as Parameters<typeof mbankFile>[0];

const tile = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} `) });
const envelope = async (page: Page, name: string, amount: number, more: object = {}) => {
  const r = await page.request.post('/api/envelopes', { data: { month: NOW, name, amount, ...more } });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).id as number;
};
const home = async (page: Page) => {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
  await startEnvelopes(page.request, NOW);
};

/** The colour of the tile, the paint of its flap and of its bar. */
const looks = (e: Locator) =>
  e.evaluate((host) => {
    const probe = document.createElement('i');
    probe.style.color = getComputedStyle(host).getPropertyValue('--c');
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    const paint = (part: string) => {
      const s = getComputedStyle(host.querySelector(part)!);
      return { color: s.backgroundColor, image: s.backgroundImage };
    };
    return { color, flap: paint('.flap'), bar: paint('.level i') };
  });
const grey = { color: FLAP, image: 'none' };

test('an envelope over its amount, without an envelope, all and fixed payments show their states @phone', async ({
  page,
}) => {
  await home(page);
  for (let i = 0; i < 8; i++) await envelope(page, `Koperta ${i}`, 100);
  const bill = await page.request.post('/api/bills', {
    data: { name: 'Internet', anchor: `${NOW}-28`, amount: 80, cycle: 'monthly' },
  });
  expect(bill.ok()).toBe(true);
  await page.goto('/envelopes');

  const over = tile(page, 'Transport').locator('ui-envelope');
  await expect(over).toHaveClass(/over/);
  await expect(over).toHaveCSS('border-top-color', ERR);
  await expect(over.locator('strong')).toHaveCSS('color', ERR);
  await expect(over.locator('.note')).toHaveText('za dużo');
  await expect(over.locator('.note')).toHaveCSS('color', ERR);
  await expect(over.locator('.level i')).toHaveCSS('background-color', ERR);
  const [bar, track] = await Promise.all([
    over.locator('.level i').evaluate((e) => e.getBoundingClientRect().width),
    over.locator('.level').evaluate((e) => e.getBoundingClientRect().width),
  ]);
  expect(bar).toBeCloseTo(track, 0);
  expect((await looks(over)).flap).toEqual(grey);

  const calm = tile(page, 'Jedzenie').locator('ui-envelope');
  await expect(calm).not.toHaveClass(/over/);
  await expect(calm).toHaveCSS('background-color', WHITE);
  const own = await looks(calm);
  expect(own.flap).toEqual(grey);
  expect(own.bar).toEqual({ color: own.color, image: 'none' });

  const loose = tile(page, 'Bez koperty').locator('ui-envelope');
  await expect(loose).toHaveCSS('border-top-style', 'dashed');
  await expect(loose.locator('.flap')).toHaveCount(0);

  const fixed = page.locator('button.fixed');
  await expect(fixed).toHaveCSS('background-color', WHITE);
  const small = fixed.locator('ui-envelope.tiny');
  await expect(small).toHaveAttribute('style', /--c: var\(--env-0\)/);
  await expect(small.locator('.flap')).toHaveCSS('background-color', FLAP);

  await page.goto('/');
  const all = page.getByTestId('budget').getByRole('listitem').last();
  await expect(all).toContainText('Wszystkie');
  await expect(all.locator('ui-envelope')).toHaveCSS('border-top-style', 'dashed');
  await expect(all.locator('.flap')).toHaveCount(0);
  const first = page.getByTestId('budget').getByRole('listitem').first().locator('ui-envelope');
  await expect(first.locator('.flap')).toHaveCSS('background-color', FLAP);
  await expect(first.locator('.level i')).toHaveCSS('background-image', 'none');
  const todo = page.getByTestId('todo').locator('ui-envelope.tiny').first();
  await expect(todo).toHaveClass(/over/);
  await expect(todo.locator('.flap')).toHaveCSS('background-color', FLAP);
});

test('large tiles are low, five in a row on a computer and two on a phone, jars in the same columns', async ({
  page,
}) => {
  await home(page);
  await envelope(page, 'Remont', 100);
  const jar = await page.request.post('/api/savings/jars', { data: { name: 'Wakacje', target: 7000 } });
  expect(jar.ok(), await jar.text()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/envelopes');
  const planned = page.locator('section[aria-label="Zaplanowane na ten miesiąc"] .tile');
  await expect(planned.first()).toBeVisible();
  const boxes = await planned.evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
  for (const b of boxes) expect(b.height).toBeLessThanOrEqual(130);
  expect(boxes.filter((b) => b.y === boxes[0]!.y)).toHaveLength(5);
  const jarTile = page.locator('.tile.jar').first();
  const [jarBox, firstBox] = [(await jarTile.boundingBox())!, boxes[0]!];
  expect(jarBox.width).toBeCloseTo(firstBox.width, 0);
  expect(jarBox.height).toBeLessThanOrEqual(140);

  await page.setViewportSize({ width: 390, height: 844 });
  const phone = await planned.evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
  expect(phone.filter((b) => b.y === phone[0]!.y)).toHaveLength(2);
});

test('a long amount shows whole on a phone, also with text twice as large @phone', async ({ page }) => {
  await home(page);
  const { envelopes } = await (await page.request.get(`/api/envelopes?month=${NOW}`)).json();
  const food = envelopes.find((e: { name: string }) => e.name === 'Jedzenie');
  const set = await page.request.put('/api/envelopes/amounts', {
    data: { month: NOW, following: false, envelopes: [{ id: food.id, amount: 13300.5 }] },
  });
  expect(set.ok(), await set.text()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/envelopes');
  const food2 = tile(page, 'Jedzenie').locator('ui-envelope');
  await expect(food2.locator('strong')).toHaveText('12 400,50 zł');
  await expect(food2.locator('.note')).toHaveText('z 13 300,50 zł');
  const whole = () =>
    food2.evaluate((host) => {
      const own = host.getBoundingClientRect();
      return [...host.querySelectorAll('strong, .note')].every((e) => {
        const r = e.getBoundingClientRect();
        return e.scrollWidth <= e.clientWidth + 1 && r.left >= own.left && r.right <= own.right;
      });
    });
  expect(await whole()).toBe(true);
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await expect(food2.locator('strong')).toHaveCSS('font-size', '36px');
  expect(await whole()).toBe(true);
});

test('one envelope has one colour on its tile, in Budget, Reports, the dashboard and transactions', async ({
  page,
}) => {
  await home(page);
  const { envelopes } = await (await page.request.get(`/api/envelopes?month=${NOW}`)).json();
  const food = envelopes.find((e: { name: string }) => e.name === 'Jedzenie');
  const changed = await page.request.patch(`/api/envelopes/${food.id}`, {
    data: { name: 'Jedzenie', color: 5, icon: 'shopping', userId: null },
  });
  expect(changed.ok(), await changed.text()).toBe(true);
  const five = /var\(--env-5\)/;

  await page.goto('/envelopes');
  await expect(tile(page, 'Jedzenie').locator('ui-envelope')).toHaveAttribute('style', five);

  await page.goto('/budget/spending');
  await expect(
    page.locator('ul.groups li').filter({ hasText: 'Jedzenie' }).first().locator('.dot'),
  ).toHaveAttribute('style', five);

  await page.goto('/reports');
  await page.getByRole('button', { name: 'Kategorie' }).click();
  const average = page.getByRole('list', { name: /Średnie wydatki w miesiącu/ });
  await expect(average.getByRole('listitem').filter({ hasText: 'Jedzenie' }).locator('.bar')).toHaveAttribute(
    'style',
    five,
  );

  await page.goto('/');
  await expect(
    page.getByTestId('budget').getByRole('listitem').filter({ hasText: 'Jedzenie' }).locator('ui-envelope'),
  ).toHaveAttribute('style', five);

  await page.goto('/transactions');
  await expect(
    page
      .getByRole('row', { name: /BIEDRONKA/ })
      .first()
      .locator('td.dest ui-mark'),
  ).toHaveAttribute('style', five);
});

test('tiles and the picker of colours keep their contrast in all eight colours', async ({
  page,
  browser,
}) => {
  await home(page);
  for (let color = 0; color < 8; color++) await envelope(page, `Koperta ${color}`, 100, { color });
  // Every tile on the screen at once: only what is drawn can be measured.
  await page.setViewportSize({ width: 1280, height: 2000 });
  await page.goto('/envelopes');
  await expect(tile(page, 'Koperta 7')).toBeVisible();
  const planned = 'section[aria-label="Zaplanowane na ten miesiąc"]';
  expect(await contrasts(browser, page, planned, 'ui-envelope :is(.name, strong, .note)')).toEqual([]);
  expect(await contrasts(browser, page, planned, 'ui-envelope .seal', 3)).toEqual([]);

  await page.goto('/');
  await expect(page.getByTestId('budget').getByRole('listitem')).toHaveCount(8);
  expect(await contrasts(browser, page, '[data-testid="budget"] ul', 'ui-envelope strong')).toEqual([]);
  expect(await contrasts(browser, page, '[data-testid="budget"] ul', 'ui-envelope .seal', 3)).toEqual([]);

  await page.goto('/envelopes');
  await tile(page, 'Koperta 0').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zmień' }).click();
  const picks = page.getByRole('group', { name: 'Kolor' }).getByRole('button');
  await expect(picks).toHaveCount(8);
  for (let color = 0; color < 8; color++) {
    await picks.nth(color).click();
    await expect(picks.nth(color)).toHaveAttribute('aria-pressed', 'true');
    const found = await contrasts(
      browser,
      page,
      'app-envelope-edit form',
      ':is(.color[aria-pressed="true"], .icon)',
      3,
    );
    expect(found, `colour ${color}`).toEqual([]);
  }
});

test('the flap opens a little on pointing, and not with less motion', async ({ page }) => {
  await home(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/envelopes');
  const flap = tile(page, 'Jedzenie').locator('.flap');
  await tile(page, 'Jedzenie').hover();
  await expect(flap).toHaveCSS('transform', 'none');
  await expect(flap).toHaveCSS('transition-duration', '0s');

  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await tile(page, 'Jedzenie').hover();
  await expect(flap).not.toHaveCSS('transform', 'none');
});
