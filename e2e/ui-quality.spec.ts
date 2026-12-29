import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { inYears, mbankFile, noSidewaysScroll, signUp, sql, uploadBank } from './helpers';
import { contrasts } from './contrast.helpers';
import { flaws, focusFlaws, headerFlaws } from './flaws';
import { LONG, SCREENS } from './seed';
import { onDay } from './on-day';
import { test as onSeeded } from './seeded';

/** Things to do of a story on 20 and 21 December 2026. */
const on20th = onDay('2026-12-20');
const on21st = onDay('2026-12-21');

const WIDTHS = [320, 360, 390, 768, 961, 1024, 1200, 1280, 1680];

for (const view of SCREENS) {
  onSeeded(`${view} holds at every width with long names and large amounts`, async ({ page, open }) => {
    await open(view);
    const found: string[] = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      // The start asks its questions on an empty page, without the menu and the header.
      const all = [
        ...(await page.evaluate(flaws)),
        ...(view === '/start' ? [] : await page.evaluate(headerFlaws)),
      ];
      if (width === 390) all.push(...(await page.evaluate(focusFlaws)));
      found.push(...all.map((f) => `@${width}: ${f}`));
    }
    expect(found).toEqual([]);
  });

  onSeeded(`${view} does not scroll sideways on a phone with text twice as large`, async ({ page, open }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(view);
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    await page.waitForTimeout(100);
    await noSidewaysScroll(page);
  });

  onSeeded(`${view} has no accessibility violations`, async ({ page, open }) => {
    const found: string[] = [];
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await open(view);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      for (const v of violations)
        found.push(
          `@${width}: ${v.id} ${v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(' '))
            .join(' | ')}`,
        );
    }
    expect(found).toEqual([]);
  });
}

test('the sign-in screen holds at every width without accessibility violations', async ({ page }) => {
  test.setTimeout(60_000);
  const found: string[] = [];
  await page.goto('/sign-in');
  await page.waitForLoadState('networkidle');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    for (const f of await page.evaluate(flaws)) found.push(`/sign-in @${width}: ${f}`);
    if (width !== 390 && width !== 1280) continue;
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`/sign-in @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});

test('the question of the balance after an upload holds at every width without accessibility violations', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page);
  await page.goto('/import?from=bank');
  const name = `Konto o bardzo długiej nazwie ${'x'.repeat(30)}`;
  await page
    .locator('app-source-import input[type=file]')
    .last()
    .setInputFiles(mbankFile([['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 1234567.89]]));
  await page.getByLabel('Nazwa nowego konta').fill(name);
  await page.getByRole('button', { name: 'Zapisz 1 nowych' }).click();
  await page.getByTestId('ask-balance').getByLabel('Saldo w złotych').fill('-9 876 543,21');
  const found: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    for (const f of await page.evaluate(flaws)) found.push(`@${width}: ${f}`);
    if (width !== 390 && width !== 1280) continue;
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`@${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});

test('the app-wide search holds with long names and has no accessibility violations', async ({ page }) => {
  await signUp(page);
  const month = new Date().toISOString().slice(0, 7);
  await uploadBank(page.request, mbankFile([[`${month}-01`, LONG, LONG, -123456.78]]));
  await page.request.post('/api/envelopes', {
    data: { month, name: LONG.slice(0, 40), amount: 100 },
  });
  const found: string[] = [];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard');
    if (width < 960) {
      await page.getByRole('button', { name: 'Więcej', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Szukaj', exact: true }).click();
    } else {
      await page.locator('app-shell main').waitFor();
      await page.keyboard.press('Control+k');
    }
    await page.getByRole('combobox').fill('Przedsiębiorstwo');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const f of await page.evaluate(flaws)) found.push(`search @${width}: ${f}`);
    const { violations } = await new AxeBuilder({ page })
      .include('dialog[open]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`search @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});

on20th(
  'things to do hold with long names, every drawing and the state with nothing left',
  async ({ page }) => {
    await signUp(page);
    const r = page.request;
    const day = '2026-12-20';
    await r.get('/api/badges/news');
    await r.post('/api/badges/seen');
    await uploadBank(r, mbankFile([['2026-12-01', LONG, LONG, -900]]));
    await r.post('/api/envelopes', { data: { month: '2026-12', name: LONG.slice(0, 40), amount: 100 } });
    await r.post('/api/bills', {
      data: {
        name: LONG.slice(0, 60),
        amount: 123_456.78,
        cycle: 'monthly',
        anchor: '2026-12-22',
        accountId: null,
      },
    });
    await r.post('/api/reminders', { data: { title: LONG.slice(0, 120), day } });
    await page.clock.setFixedTime(new Date(`${day}T10:00:00`));
    const found: string[] = [];
    const check = async (state: string, width: number) => {
      for (const f of await page.evaluate(flaws)) found.push(`${state} @${width}: ${f}`);
      const { violations } = await new AxeBuilder({ page })
        .include('[data-testid=todo]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      for (const v of violations) found.push(`${state} @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
    };
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dashboard');
      const todo = page.getByTestId('todo');
      await expect(todo.getByRole('listitem').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      // Two lines at most in a row: a long name is cut with an ellipsis.
      for (const text of await todo.locator('li .text').all())
        expect((await text.boundingBox())!.height).toBeLessThan(48);
      await check('list', width);
    }
    for (const own of await page
      .getByTestId('todo')
      .getByRole('button', { name: /^Zrobione: / })
      .all())
      await own.click();
    await page
      .getByTestId('todo')
      .getByRole('button', { name: /^Zapłacone: / })
      .click();
    await expect(
      page.getByTestId('todo').getByTestId('all-done').or(page.getByTestId('todo').locator('li')),
    ).not.toHaveCount(0);
    await check('after', 1280);
    expect(found).toEqual([]);
  },
);

test('a sheet on a phone is as tall as its content, and removing a jar asks first', async ({ page }) => {
  await signUp(page);
  await page.request.post('/api/savings/jars', {
    data: { name: 'Wakacje', target: 8000, monthly: 500, due: inYears(4, '07'), initial: 100 },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/savings/jars');
  await page.getByRole('button', { name: 'Odłóż albo wyjmij' }).click();
  const sheet = (await page.locator('dialog[open]').boundingBox())!;
  const panel = (await page.locator('dialog[open] .panel').boundingBox())!;
  expect(Math.abs(sheet.height - panel.height)).toBeLessThan(2);
  expect(Math.round(sheet.y + sheet.height)).toBe(844);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Zmień' }).click();
  await page.getByRole('button', { name: 'Usuń skarbonkę' }).click();
  await page.getByRole('button', { name: 'Usuń na pewno' }).click();
  await expect(page.getByText('Skarbonka Wakacje usunięta.')).toBeVisible();
});

test('a loan installment in the transaction panel holds with long names', async ({ page }) => {
  await signUp(page);
  const account = await (
    await page.request.post('/api/bank/accounts', { data: { name: LONG.slice(0, 60) } })
  ).json();
  const day = Math.min(new Date().getUTCDate(), 28);
  const loan = await (
    await page.request.post('/api/loans', {
      data: {
        name: LONG.slice(0, 60),
        amount: 1_380_000,
        firstDue: '2022-10-15',
        months: 360,
        rate: 7.05,
        kind: 'equal',
        accountId: account.id,
        dueDay: day,
      },
    })
  ).json();
  const { installment } = await (await page.request.get(`/api/loans/${loan.id}`)).json();
  await page.request.post('/api/bank/transactions', {
    data: { accountId: account.id, date: installment.due, amount: -installment.payment, description: LONG },
  });
  await page.goto('/transactions');
  await page.getByRole('button', { name: `Szczegóły: ${LONG}` }).click();
  const panel = page.getByRole('dialog', { name: 'Transakcja' });
  await expect(panel.getByRole('heading', { name: 'Rata kredytu' })).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    const over = await panel.locator('app-tx-installment').evaluate((e) =>
      [e, ...e.querySelectorAll('*')]
        .filter((x) => {
          const st = getComputedStyle(x);
          return x.scrollWidth > x.clientWidth + 2 && st.overflow === 'visible' && st.display !== 'inline';
        })
        .map((x) => `<${x.tagName.toLowerCase()}.${x.className}> ${(x.textContent ?? '').slice(0, 40)}`),
    );
    expect(over, `@${width}`).toEqual([]);
    await noSidewaysScroll(page);
  }
  const { violations } = await new AxeBuilder({ page }).include('app-tx-installment').analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test('the profile and the logo stay in view on a low screen, a dialog keeps its title and buttons', async ({
  page,
}) => {
  await signUp(page);
  await page.setViewportSize({ width: 1200, height: 480 });
  await page.goto('/envelopes');
  for (const part of [
    page.locator('.corner .brand'),
    page.getByRole('button', { name: /konto i ustawienia$/ }),
  ])
    await expect(part).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.evaluate((d) => d.scrollTo(0, 80));
  await expect(dialog.getByRole('heading', { name: 'Nowa koperta' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Dodaj', exact: true })).toBeInViewport({ ratio: 1 });
});

test('the page of a one-time link holds at every width without accessibility violations', async ({
  page,
}) => {
  await signUp(page);
  const { id } = await (await page.request.get('/api/auth/me')).json();
  await page.request.post('/api/auth/logout');
  const token = `quality-${id}`;
  await sql(
    `INSERT INTO access_links (user_id, token_hash, expires_at)
     VALUES ($1, encode(sha256($2::bytea), 'hex'), now() + interval '1 hour')`,
    [id, token],
  );
  // The code of two-step sign-in is the longest form of the page.
  await sql(`UPDATE users SET totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = $1`, [id]);
  for (const link of [token, 'nie-ma']) {
    await page.goto(`/access/${link}`);
    await expect(page.locator('ui-card form, ui-card ui-empty').first()).toBeVisible();
    const found: string[] = [];
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      found.push(...(await page.evaluate(flaws)).map((f) => `@${width}: ${f}`));
      await noSidewaysScroll(page);
    }
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect([...found, ...violations.map((v) => v.id)], link).toEqual([]);
  }
});

on21st(
  'the menu with the numbers of reminders and their window hold in the three states and on a phone',
  async ({ page, browser }) => {
    await signUp(page);
    await page.clock.setFixedTime(new Date('2026-12-21T10:00:00'));
    await page.request.post('/api/investments/operations', {
      data: {
        newAccount: { name: 'IKE Ola', broker: 'other', wrapper: 'ike' },
        items: [{ type: 'deposit', date: '2026-03-01', amount: 1000 }],
      },
    });
    for (const [name, anchor] of [
      ['Prąd', '2026-12-22'],
      [LONG.slice(0, 60), '2026-12-23'],
    ])
      await page.request.post('/api/bills', {
        data: { name, amount: 123456.78, cycle: 'monthly', anchor, accountId: null },
      });
    await page.request.post('/api/reminders', { data: { title: LONG.slice(0, 120), day: '2026-12-21' } });
    const found: string[] = [];
    const axe = async (at: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      found.push(...violations.map((v) => `${at}: ${v.id} ${v.nodes[0]?.target.join(' ')}`));
    };
    const window_ = page.getByRole('dialog', { name: 'Przypomnienia' });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/budget');
    const count = page.locator('#menu').getByTestId('menu-reminders');
    await expect(count).toHaveCount(3);
    for (const state of ['full', 'icons', 'hidden']) {
      await expect(page.locator('app-shell')).toHaveAttribute('data-menu', state);
      // The menu changes its width smoothly.
      await page.waitForTimeout(400);
      found.push(...(await page.evaluate(flaws)).map((f) => `@1280 ${state}: ${f}`));
      if (state !== 'hidden') {
        found.push(
          ...(await contrasts(browser, page, '#menu', '.count em')).map((f) => `@1280 ${state}: ${f}`),
        );
        await axe(`@1280 ${state}`);
        await count.first().click();
        await expect(window_.getByRole('listitem').first()).toBeVisible();
        found.push(...(await page.evaluate(flaws)).map((f) => `@1280 ${state} window: ${f}`));
        await axe(`@1280 ${state} window`);
        await page.keyboard.press('Escape');
      }
      await page.locator('app-shell .size').click();
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/budget');
    const bar = page.getByRole('navigation', { name: 'Nawigacja', exact: true });
    await expect(bar.getByTestId('bar-reminders')).toHaveCount(3);
    found.push(...(await page.evaluate(flaws)).map((f) => `@390: ${f}`));
    found.push(...(await contrasts(browser, page, 'app-phone-menu', '.dot')).map((f) => `@390: ${f}`));
    await bar.getByRole('link', { name: /^Oszczędzanie/ }).click();
    const bell = page.getByRole('dialog').getByRole('button', { name: 'Pokaż 2 przypomnienia' });
    await expect(page.getByRole('dialog').getByTestId('sheet-reminders')).toHaveCount(2);
    found.push(...(await page.evaluate(flaws)).map((f) => `@390 sheet: ${f}`));
    found.push(...(await contrasts(browser, page, 'dialog[open]', '.bell')).map((f) => `@390 sheet: ${f}`));
    expect((await bell.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await axe('@390 sheet');
    await bell.click();
    await expect(window_.getByRole('listitem')).toHaveCount(2);
    found.push(...(await page.evaluate(flaws)).map((f) => `@390 window: ${f}`));
    found.push(...(await page.evaluate(focusFlaws)).map((f) => `@390 window: ${f}`));
    await axe('@390 window');
    expect(found).toEqual([]);
  },
);
