import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';
import { LONG, SCREENS } from './seed';
import { test as onSeeded } from './seeded';

const WIDTHS = [360, 390, 768, 1024, 1280, 1920];

/** What a careful eye would object to. Runs in the page. */
function flaws(): string[] {
  const out: string[] = [];
  const hidden = (e: Element) => {
    for (let p: Element | null = e; p; p = p.parentElement)
      if (getComputedStyle(p).clipPath !== 'none') return true;
    return false;
  };
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !hidden(e);
  };
  const name = (e: Element) =>
    `<${e.tagName.toLowerCase()}> "${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`;
  const lines = (e: Element) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const tops = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 6).map((r) => r.top);
    return tops.length ? Math.round((Math.max(...tops) - Math.min(...tops)) / 14) : 0;
  };

  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 0) out.push(`the page scrolls sideways by ${over}px`);

  for (const e of document.querySelectorAll('button, a[uiButton], [role="button"]')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 24 || r.height < 24)
      out.push(`too small to tap (${r.width | 0}x${r.height | 0}): ${name(e)}`);
    const wraps = getComputedStyle(e).whiteSpace !== 'nowrap';
    if (!wraps && e.scrollWidth > e.clientWidth + 1) out.push(`text wider than its button: ${name(e)}`);
  }
  for (const e of document.querySelectorAll('ui-stat strong, ui-pill, ui-segmented button, .num, td.right')) {
    if (
      visible(e) &&
      lines(e.matches('td') ? (e.querySelector('strong') ?? e) : e) > 1 &&
      !e.querySelector('.sub')
    )
      out.push(`a number or label broken into lines: ${name(e)}`);
  }
  const main = document.querySelector('main') ?? document.body;
  for (const e of main.querySelectorAll('*')) {
    if (!visible(e) || e.closest('svg') || !e.childNodes.length) continue;
    const s = getComputedStyle(e);
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (
      own &&
      s.overflow === 'hidden' &&
      e.scrollWidth > e.clientWidth + 1 &&
      !e.hasAttribute('title') &&
      !e.matches('label')
    )
      out.push(`cut text without a title: ${name(e)}`);
    if (own && e.scrollWidth > e.clientWidth + 2 && s.overflow === 'visible' && s.display !== 'inline')
      out.push(`text sticks out of its box: ${name(e)}`);
    if (own && parseFloat(s.fontSize) < 12) out.push(`text below 12px: ${name(e)}`);
  }
  // Cards of one row should not overlap, and text should not cover text.
  const cards = [...document.querySelectorAll('ui-card')]
    .filter(visible)
    .map((e) => e.getBoundingClientRect());
  cards.forEach((a, i) =>
    cards.slice(i + 1).forEach((b) => {
      const inside = b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom;
      if (inside) out.push('a card inside a card');
      else if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
        out.push('cards overlap');
    }),
  );
  return [...new Set(out)];
}

/** The header every screen shares: one, from edge to edge, low, with the views under the title. */
function headerFlaws(): string[] {
  const bands = document.querySelectorAll('app-header header');
  const titles = document.querySelectorAll('h1');
  if (bands.length !== 1 || titles.length !== 1) return [`${bands.length} headers, ${titles.length} titles`];
  const out: string[] = [];
  const band = bands[0]!.getBoundingClientRect();
  const strip = bands[0]!.querySelector('.strip')?.getBoundingClientRect();
  const main = document.querySelector('main')!.getBoundingClientRect();
  if (Math.abs(band.left - main.left) > 1 || Math.abs(band.right - main.right) > 1)
    out.push('the header does not reach the edges');
  if (strip && strip.top < titles[0]!.getBoundingClientRect().bottom) out.push('views beside the title');
  if (innerWidth >= 1280 && band.height > (strip ? 130 : 60)) out.push(`the header is ${band.height}px high`);
  return out;
}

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
      found.push(...all.map((f) => `@${width}: ${f}`));
    }
    expect(found).toEqual([]);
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

test('the welcome page for visitors holds at every width without accessibility violations', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const found: string[] = [];
  await page.goto('/welcome');
  await page.waitForLoadState('networkidle');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    for (const f of await page.evaluate(flaws)) found.push(`/welcome @${width}: ${f}`);
    if (width !== 390 && width !== 1280) continue;
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`/welcome @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});

test('the app-wide search holds with long names and has no accessibility violations', async ({ page }) => {
  await signUp(page);
  const month = new Date().toISOString().slice(0, 7);
  await uploadBank(page.request, mbankFile([[`${month}-01`, LONG, LONG, -123456.78]]));
  await page.request.post('/api/envelopes', {
    data: { month, name: LONG.slice(0, 40), group: 'daily', plan: 100, categoryIds: [] },
  });
  const found: string[] = [];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard');
    if (width < 960) {
      await page.getByRole('button', { name: 'Więcej', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Szukaj albo zapytaj' }).click();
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

test('a sheet on a phone is as tall as its content, and removing a jar asks first', async ({ page }) => {
  await signUp(page);
  await page.request.post('/api/savings/jars', {
    data: { name: 'Wakacje', target: 8000, monthly: 500, due: '2030-07', initial: 100 },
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

test('the profile and feedback stay in view on a low screen, a dialog keeps its title and buttons', async ({
  page,
}) => {
  await signUp(page);
  await page.setViewportSize({ width: 1200, height: 480 });
  await page.goto('/envelopes');
  const side = page.getByRole('navigation', { name: 'Główna nawigacja' });
  for (const part of [
    side.getByRole('link', { name: 'Feedback' }),
    side.getByRole('button', { name: 'Wyloguj się' }),
  ])
    await expect(part).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.evaluate((d) => d.scrollTo(0, 80));
  await expect(dialog.getByRole('heading', { name: 'Nowa koperta' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Dodaj kopertę' })).toBeInViewport({ ratio: 1 });
});
