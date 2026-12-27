/** What a careful eye would object to on a screen. These run in the page, so each stands on its own. */

/** What a careful eye would object to. Runs in the page. */
export function flaws(): string[] {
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
  // A control cut by the edge of a card, a table or a list that scrolls. Switches, views, days and the row of sorting headings
  // scroll inside themselves on purpose.
  const controls = [...document.querySelectorAll('a[href], button, input, select, textarea')].filter(
    (e) => visible(e) && !e.closest('svg'),
  );
  for (const e of controls) {
    if (e.closest('ui-segmented, app-header .strip, thead, app-payment-calendar, [data-scrolls]')) continue;
    const r = e.getBoundingClientRect();
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!p.matches('ui-card, dialog') && getComputedStyle(p).overflowX === 'visible') continue;
      const box = p.getBoundingClientRect();
      if (box.width < 2) break;
      if (r.left < box.left - 1 || r.right > box.right + 1) {
        out.push(`cut by <${p.tagName.toLowerCase()}>: ${name(e)} ${e.getAttribute('aria-label') ?? ''}`);
        break;
      }
      // Above everything else on the screen: what is around it cuts nothing.
      if (p.matches('dialog, [popover]')) break;
    }
    if (e.matches('.v-icon') && r.width < 40)
      out.push(`squeezed to ${r.width}px: ${e.getAttribute('aria-label')}`);
  }
  for (const e of document.querySelectorAll('ui-table')) {
    const more = e.scrollWidth - e.clientWidth;
    if (visible(e) && more > 0 && !(e.matches('[data-scrolls]') && innerWidth > 760))
      out.push(`a table ${more}px wider than its place: ${name(e)}`);
  }
  if (innerWidth <= 760)
    for (const e of document.querySelectorAll('tfoot tr'))
      if (visible(e) && !/\d/.test((e as HTMLElement).innerText))
        out.push(`a row of sums without a number: ${name(e)}`);
  const links = new Map<string, string>();
  for (const e of document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) {
    const said = (e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
    if ((links.get(said) ?? e.href) !== e.href) out.push(`two links of one name: ${said}`);
    links.set(said, e.href);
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

/** The header every screen shares: one band from edge to edge, low, with only the levels and the title; the views and
 * actions stand in the row under it. */
export function headerFlaws(): string[] {
  const bands = document.querySelectorAll('app-header header');
  const titles = document.querySelectorAll('h1');
  if (bands.length !== 1 || titles.length !== 1) return [`${bands.length} headers, ${titles.length} titles`];
  const out: string[] = [];
  const band = bands[0]!.getBoundingClientRect();
  const main = document.querySelector('main')!.getBoundingClientRect();
  if (Math.abs(band.left - main.left) > 1 || Math.abs(band.right - main.right) > 1)
    out.push('the header does not reach the edges');
  if (bands[0]!.querySelector('[appMain], [appMore], .strip')) out.push('views or actions on the band');
  const computer = innerWidth > 960;
  if (computer && band.height !== 64) out.push(`the header is ${band.height}px high`);
  const row = document.querySelector('app-header .under')!;
  const parts = [...row.querySelectorAll('.strip, [appMain], [appMore]')].filter((e) => e.checkVisibility());
  // The band stays on a computer at the top of the page, so a scrolled page slides the row under it on purpose.
  const below = computer ? band.height - scrollY : band.bottom;
  for (const e of parts) {
    const r = e.getBoundingClientRect();
    if (r.top < below) out.push(`over the band: ${e.textContent?.trim().slice(0, 30)}`);
    const word = e.querySelector('span');
    if (e.matches('[appMain], [appMore]') && !(word && word.getBoundingClientRect().width > 1))
      out.push(`an action without its name: ${e.getAttribute('aria-label') ?? e.textContent?.trim()}`);
  }
  if (row.querySelectorAll('[appMain]').length > 1) out.push('more than one main action');
  const r = row.getBoundingClientRect();
  if (!parts.length && !row.querySelector('.pick > *') && r.height > 0)
    out.push('an empty row under the band');
  return out;
}

/** Controls that get the focus where nobody sees them: under the bottom menu, under the header or with no size. */
export function focusFlaws(): string[] {
  const out: string[] = [];
  const bars = [...document.querySelectorAll('app-phone-menu .bar, app-phone-menu .rest')]
    .filter((b) => b.checkVisibility())
    .filter(() => !document.querySelector('dialog[open]'));
  const root = document.querySelector('dialog[open]') ?? document.querySelector('main') ?? document.body;
  for (const e of root.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, summary, [tabindex]',
  )) {
    if (e.tabIndex < 0 || e.closest('app-header') || !e.checkVisibility() || e.matches(':disabled')) continue;
    e.focus();
    if (document.activeElement !== e) continue;
    const said = `${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 40)} <${e.tagName.toLowerCase()}>`;
    // A field of a file is hidden and shows its focus on the label around it.
    const shown = e.matches('input') && e.offsetWidth < 2 ? (e.closest('label') ?? e.parentElement!) : e;
    const r = shown.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) out.push(`the focus on something without size: ${said}`);
    for (const bar of bars) {
      const b = bar.getBoundingClientRect();
      if (
        r.height < b.top &&
        r.right > b.left &&
        r.left < b.right &&
        r.bottom > b.top + 1 &&
        r.top < b.bottom - 1
      )
        out.push(`the focus under <${bar.className.split(' ')[0]}>: ${said}`);
    }
  }
  return [...new Set(out)];
}
