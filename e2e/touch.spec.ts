import { expect, type Page, test } from '@playwright/test';
import { headerAction, joinHousehold, signUp } from './helpers';
import { onDay } from './on-day';
import { test as onSeeded } from './seeded';

/** Dates of the tax year are checked for 2026 (apps/api/src/tax). */
const inTaxYear = onDay('2026-12-20', onSeeded);

const NAME = 'Bartłomiej-Konstanty Wielkopolski';

/** Every shared control of a screen, with the height of what a finger hits. */
const targets = () => {
  const list = [
    ...document.querySelectorAll<HTMLElement>(
      'app-header :is([appMain], [appMore], .strip a), main :is([uiButton], .small, .v-link, .v-icon, .v-secondary, ui-segmented button, ui-details > details > summary, th .sort, .open)',
    ),
  ].filter((e) => {
    const r = e.getBoundingClientRect();
    // The headings of a short table are hidden on a phone.
    const hidden = (e.closest('thead')?.getBoundingClientRect().width ?? 9) <= 1;
    return e.checkVisibility() && !hidden && r.width > 1 && r.height > 1 && e.matches('a, button, summary');
  });
  // The link of a whole row or card covers all of it.
  const box = (e: Element) => (e.matches('.open') ? (e.closest('.whole') ?? e) : e).getBoundingClientRect();
  const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40);
  const low = list.filter((e) => box(e).height < 43.5).map((e) => `${name(e)}: ${box(e).height}`);
  const touching: string[] = [];
  list.forEach((a, i) =>
    list.slice(i + 1).forEach((b) => {
      if (a.contains(b) || b.contains(a)) return;
      const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1)
        touching.push(`${name(a)} / ${name(b)}`);
    }),
  );
  return { count: list.length, low, touching };
};

onSeeded.describe('with a finger', () => {
  onSeeded.use({ hasTouch: true, isMobile: true });
  for (const width of [390, 768])
    for (const view of [
      '/dashboard',
      '/transactions',
      '/investments',
      '/investments/assets',
      '/loans/{loan}',
      '/loans/{loan}?view=schedule',
    ])
      onSeeded(
        `controls of ${view} are 44 px high at ${width} px and do not overlap`,
        async ({ page, open }) => {
          await page.setViewportSize({ width, height: 900 });
          await open(view);
          expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
          const found = await page.evaluate(targets);
          expect(found.count).toBeGreaterThan(1);
          expect(found).toMatchObject({ low: [], touching: [] });
        },
      );
});

/** A home with one account and another person of a given name. */
async function twoPeople(page: Page, other: Page, name: string) {
  await signUp(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  await signUp(other);
  await other.request.patch('/api/auth/me', { data: { name } });
  const id = await joinHousehold(other, me.householdId, 'viewer');
  const account = await (
    await page.request.post('/api/bank/accounts', { data: { name: 'Konto wspólne' } })
  ).json();
  return { id, account: account.id as number };
}

test('the picker of what a person sees is whole beside a short name and under a long one', async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  await twoPeople(page, other, NAME);
  const place = () =>
    page.getByRole('combobox', { name: /widzi: Konto wspólne/ }).evaluateAll((all) =>
      all.map((s) => {
        const [r, c] = [s.getBoundingClientRect(), s.closest('ui-card')!.getBoundingClientRect()];
        const row = s.closest('td')!.getBoundingClientRect();
        return { whole: r.left >= c.left && r.right <= c.right - 15, oneLine: row.height < r.height + 20 };
      }),
    );
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/household');
    await expect(page.getByRole('combobox', { name: /widzi: Konto wspólne/ }).first()).toBeVisible();
    const found = await place();
    expect(found.length).toBeGreaterThan(0);
    expect(
      found.every((p) => p.whole),
      `@${width}`,
    ).toBe(true);
  }
  await other.request.patch('/api/auth/me', { data: { name: 'Jan' } });
  await page.reload();
  await expect(page.getByRole('combobox', { name: /^Jan widzi: Konto wspólne/ })).toBeVisible();
  expect((await place()).every((p) => p.oneLine)).toBe(true);
  await other.close();
});

test('a transaction hidden from a long name keeps the table in its card and says the whole name', async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  const { id, account } = await twoPeople(page, other, NAME);
  await other.close();
  const day = new Date().toISOString().slice(0, 10);
  const tx = await (
    await page.request.post('/api/bank/transactions', {
      data: { accountId: account, date: day, amount: -1234.56, description: 'Prezent na urodziny' },
    })
  ).json();
  const hidden = await page.request.put(`/api/bank/transactions/${tx.id}/privacy`, {
    data: { hiddenFrom: [id], until: null },
  });
  expect(hidden.ok()).toBe(true);
  await page.goto('/transactions');
  for (const width of [390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByText(`ukryta przed: ${NAME}`)).toBeVisible();
    const over = await page
      .locator('main ui-table')
      .evaluateAll((t) => t.map((e) => e.scrollWidth - e.clientWidth));
    expect(Math.max(...over), `@${width}`).toBeLessThanOrEqual(0);
  }
});

onSeeded('icon buttons keep their width beside long texts', async ({ page, open }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open('/accounts/{account}');
  await (await headerAction(page, 'Zmień nazwę')).click();
  const close = page.getByRole('dialog').getByRole('button', { name: 'Zamknij' });
  expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(40);

  await open('/envelopes');
  await page.getByRole('button', { name: /^Hobby/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zmień' }).click();
  await expect(page.getByRole('button', { name: /^Usuń: / }).first()).toBeVisible();
  const bins = await page
    .getByRole('button', { name: /^Usuń: / })
    .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().width));
  expect(bins.length).toBeGreaterThan(1);
  expect(Math.min(...bins)).toBeGreaterThanOrEqual(24);
});

onSeeded(
  'the sums of the loan schedule are the same on a phone and on a computer',
  async ({ page, open }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open('/loans/{loan}?view=schedule');
    const row = page.locator('app-schedule-table tfoot tr');
    const cells = (await row.locator('td').allInnerTexts()).map((t) => t.trim());
    const [installments, , interest] = cells;
    expect(installments).toMatch(/\d/);
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await row.innerText()).replace(/\s/g, ' ')).toContain(
      `raty ${installments}: odsetki ${interest}`.replace(/\s/g, ' '),
    );
  },
);

const LISTS = ['/dashboard', '/accounts', '/budget/spending', '/investments/costs', '/import', '/settings'];
/** Space of the first and the last row of every list that starts or ends a card. */
const spaces = () => {
  const out: string[] = [];
  const seen = (e: Element) => e.checkVisibility() && e.getBoundingClientRect().height > 1;
  const inside = (row: Element) => {
    let [top, bottom] = [Infinity, -Infinity];
    const add = (r: DOMRect) => {
      if (r.height < 2) return;
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    };
    // A target without a fill or a frame shows only its words; its room may lie over the padding.
    const drawn = (e: Element) => {
      const s = getComputedStyle(e);
      const words = [...e.querySelectorAll('*')].every((k) =>
        k.matches('span, strong, small, ui-icon, svg *, svg'),
      );
      return (
        !e.matches('button, a') ||
        !words ||
        s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        (parseFloat(s.borderBottomWidth) > 0 && !s.borderBottomColor.endsWith(', 0)'))
      );
    };
    for (const e of row.querySelectorAll('button, a, input, select, svg, canvas'))
      if (seen(e) && drawn(e)) add(e.getBoundingClientRect());
    const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.textContent!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      // Letters are lower than their line; the space of a line counts as text.
      const line = parseFloat(getComputedStyle(texts.currentNode.parentElement!).lineHeight) || 0;
      for (const r of range.getClientRects()) {
        const more = Math.max(0, line - r.height) / 2;
        add(new DOMRect(r.x, r.y - more, r.width, r.height + 2 * more));
      }
    }
    return { top, bottom };
  };
  const rows = (list: Element) =>
    [...list.querySelectorAll('tr, li')].filter((r) => seen(r) && !r.closest('thead'));
  const end = (e: Element, at: 0 | -1): Element | undefined => {
    let now: Element | undefined = e;
    while (now && !now.matches('ul, ol, table')) now = [...now.children].filter(seen).at(at);
    return now;
  };
  for (const card of document.querySelectorAll('main ui-card')) {
    if (!seen(card)) continue;
    const name = card.querySelector('h2')?.textContent?.trim();
    const last = end(card, -1);
    // A list beside a ring may be shorter than the ring.
    if (last && !card.querySelector('ui-ring')) {
      const gap = card.getBoundingClientRect().bottom - 1 - inside(rows(last).at(-1)!).bottom;
      const want = parseFloat(getComputedStyle(card).paddingBottom);
      if (Math.abs(gap - want) > 2) out.push(`${name}: ${gap.toFixed(1)} px under the last row, not ${want}`);
    }
    const head = card.querySelector(':scope > header');
    const next = head && [...card.children].filter(seen)[1];
    const first = next && end(next, 0);
    if (first && !(first.querySelector('thead') && seen(first.querySelector('thead')!))) {
      const gap = inside(rows(first)[0]!).top - head!.getBoundingClientRect().bottom;
      if (gap > 20) out.push(`${name}: ${gap.toFixed(1)} px over the first row`);
    }
  }
  return out;
};
onSeeded(
  'lists keep the space of their card above the first and under the last row',
  async ({ page, open }) => {
    const found: string[] = [];
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const view of LISTS) {
        await open(view);
        found.push(...(await page.evaluate(spaces)).map((f) => `${view} @${width} ${f}`));
      }
    }
    expect(found).toEqual([]);
  },
);

onSeeded('cards of the household screen are equally far apart', async ({ page, open }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await open('/household');
    const [gap, all] = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('main ui-card')].map((c) => c.getBoundingClientRect());
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.cssText = 'display:block;height:var(--gap)';
      const want = probe.offsetHeight;
      probe.remove();
      return [
        want,
        boxes
          .slice(1)
          .flatMap((b, i) => (b.left === boxes[i]!.left ? [Math.round(b.top - boxes[i]!.bottom)] : [])),
      ] as const;
    });
    expect(all.length).toBeGreaterThan(2);
    expect([...new Set(all)], `@${width}`).toEqual([gap]);
  }
});

onSeeded(
  'the actions of a loan fill the width of a phone in columns of one width, the main one first',
  async ({ page, open }) => {
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await open('/loans/{loan}');
      const acts = await page
        .locator('app-header .acts')
        .locator('[appMain], [appMore]')
        .evaluateAll((all) =>
          all.map((e) => ({
            main: e.hasAttribute('appMain'),
            r: e.getBoundingClientRect().toJSON() as DOMRect,
          })),
        );
      expect(acts.length).toBeGreaterThan(1);
      const first = [...acts].sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)[0]!;
      expect(first.main, `@${width}`).toBe(true);
      for (const { r } of acts) {
        expect(r.left, `@${width}`).toBeGreaterThanOrEqual(16);
        expect(r.right, `@${width}`).toBeLessThanOrEqual(width - 16);
      }
      expect(Math.max(...acts.map((a) => a.r.right)), `@${width}`).toBe(width - 16);
      expect(new Set(acts.map((a) => Math.round(a.r.width))).size, `@${width}`).toBe(1);
    }
  },
);

inTaxYear('dates of the tax year are split by thin lines on a phone', async ({ page, open }) => {
  const lines = () =>
    page
      .locator('app-terms-list li')
      .evaluateAll((all) => all.map((li) => getComputedStyle(li).borderTopWidth));
  await page.setViewportSize({ width: 390, height: 844 });
  await open('/tax');
  const phone = await lines();
  expect(phone.length).toBeGreaterThan(1);
  expect(phone).toEqual(['0px', ...phone.slice(1).map(() => '1px')]);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(new Set(await lines())).toEqual(new Set(['3px']));
});
