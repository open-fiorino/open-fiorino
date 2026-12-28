/** Where the content of each card starts and ends against its padding. Runs in the page, so it stands on its own. */
export function cardLines(): string[] {
  const out: string[] = [];
  const shown = (e: Element) =>
    e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    e.getBoundingClientRect().width > 1;
  const name = (e: Element) =>
    `"${(e.querySelector('h2')?.textContent ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const where = (e: Element) =>
    `<${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].join('.') : ''}> in <${e.parentElement?.tagName.toLowerCase()}>`;
  const words = (e: Element) => {
    const rects: DOMRect[] = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent!.trim() || !n.parentElement || !shown(n.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      rects.push(...[...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5));
    }
    return rects;
  };
  /** The lowest point an element paints itself, not counting what it holds. */
  const paintedTo = (e: Element) => {
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    const fill = s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none';
    // A tile framed on all sides shows its frame when pointed or chosen, so its box counts while the frame is clear.
    const tile = (['Top', 'Right', 'Bottom', 'Left'] as const).every(
      (side) => parseFloat(s[`border${side}Width`]) > 0,
    );
    if (e.matches('svg, img, canvas, input, select, textarea') || fill || tile || lineOf(e, 'Bottom'))
      return r.bottom;
    if (lineOf(e, 'Top')) return r.top + parseFloat(s.borderTopWidth);
    return -Infinity;
  };
  /** What a box that scrolls or clips leaves visible of a bottom. */
  const clipped = (e: Element, at: number, card: Element) => {
    for (let p = e.parentElement; p && p !== card; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowY !== 'visible' || s.overflowX !== 'visible')
        at = Math.min(at, p.getBoundingClientRect().bottom);
    }
    return at;
  };
  const lineOf = (e: Element, side: 'Top' | 'Bottom' | 'Left' | 'Right') => {
    const s = getComputedStyle(e);
    return (
      parseFloat(s[`border${side}Width`]) > 0 &&
      s[`border${side}Style`] !== 'none' &&
      !/rgba\(.*, 0\)$/.test(s[`border${side}Color`])
    );
  };

  for (const card of document.querySelectorAll<HTMLElement>('main ui-card')) {
    if (!shown(card) || card.querySelector('ui-empty, app-failure, ui-skeleton')) continue;
    const s = getComputedStyle(card);
    const box = card.getBoundingClientRect();
    const left = box.left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft);
    const right = box.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight);
    const bottom = box.bottom - parseFloat(s.borderBottomWidth) - parseFloat(s.paddingBottom);
    const own = (e: Element) => e.closest('ui-card') === card && !e.closest('dialog');
    const title = card.querySelector(':scope > header h2');
    const top = box.top + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop);

    // A title stands at the top line, with controls beside it or not.
    if (title && Math.abs(title.getBoundingClientRect().top - top) > 1)
      out.push(
        `${name(card)}: the title stands ${(title.getBoundingClientRect().top - top).toFixed(1)}px low`,
      );

    // A table starts at the title, or at the content when there is none, and ends at the right line.
    const ink = (e: Element) => [
      ...words(e),
      ...[...e.querySelectorAll('*')]
        .filter((i) => shown(i) && !i.parentElement!.closest('svg') && paintedTo(i) > -Infinity)
        .map((i) => i.getBoundingClientRect()),
    ];
    for (const table of card.querySelectorAll('ui-table')) {
      if (!own(table) || !shown(table) || innerWidth < 761) continue;
      const rows = [...table.querySelectorAll('tbody tr')].filter(shown);
      const cells = (r: Element) => [...r.children].filter((c) => shown(c) && ink(c).length);
      const first = rows.map(cells).find((c) => c.length)?.[0];
      if (!first) continue;
      const at = Math.min(...ink(first).map((r) => r.left));
      const line = title ? words(title)[0]!.left : left;
      if (Math.abs(at - line) > 1)
        out.push(
          `${name(card)}: a table starts ${(at - line).toFixed(1)}px from the title (${where(first)})`,
        );
      const ends = rows
        .map((r) => [...r.children].filter(shown).at(-1))
        .filter((c) => c?.matches('.right') && ink(c).length)
        .flatMap((c) => ink(c!).map((r) => r.right));
      if (ends.length && Math.abs(Math.max(...ends) - right) > 1)
        out.push(
          `${name(card)}: a table ends ${(right - Math.max(...ends)).toFixed(1)}px from the right line`,
        );
    }

    // The last thing shown ends at the padding.
    let last = -Infinity;
    let lowest: Element = card;
    const reach = (e: Element, at: number) => {
      if (at > last) [last, lowest] = [at, e];
    };
    for (const e of card.querySelectorAll('*')) {
      if (!own(e) || e.parentElement?.closest('svg') || !shown(e)) continue;
      reach(e, clipped(e, paintedTo(e), card));
    }
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const p = n.parentElement;
      if (!p || !n.textContent!.trim() || !own(p) || p.closest('svg') || !shown(p)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 0.5) reach(p, clipped(p, r.bottom, card));
    }
    // A card stretched to the height of its neighbours, or with a band at its foot, ends where its content does.
    const kids = [...card.children].filter(shown);
    const end = kids.at(-1);
    const stretched =
      end && end.getBoundingClientRect().bottom + parseFloat(getComputedStyle(end).marginBottom) < bottom - 1;
    const footed = kids.some((k) => {
      const r = k.getBoundingClientRect();
      return r.bottom >= box.bottom - 2 && r.left <= box.left + 2 && r.right >= box.right - 2;
    });
    if (!stretched && !footed && last > -Infinity && Math.abs(last - bottom) > 4)
      out.push(
        `${name(card)}: the last thing ends ${(bottom - last).toFixed(1)}px from the padding (${where(lowest)})`,
      );

    // A list with lines has them only between its rows.
    for (const list of card.querySelectorAll('*')) {
      if (!own(list) || !shown(list)) continue;
      const rows = [...list.children].filter((c) => shown(c) && getComputedStyle(c).position !== 'absolute');
      if (rows.length < 2) continue;
      // Rows side by side are columns, not a list with lines.
      if (rows[1]!.getBoundingClientRect().top < rows[0]!.getBoundingClientRect().bottom - 1) continue;
      const boxed = (r: Element) => lineOf(r, 'Left') || lineOf(r, 'Right');
      const ruled = rows.filter((r) => !boxed(r) && (lineOf(r, 'Bottom') || lineOf(r, 'Top'))).length;
      if (ruled < 2 || ruled < rows.length - 1 || list.matches('tr, thead, tfoot')) continue;
      const cells = (r: Element) => (r.matches('tr') ? [r, ...r.children] : [r]);
      if (cells(rows[0]!).some((c) => lineOf(c, 'Top')))
        out.push(`${name(card)}: a line above the first row of ${where(rows[0]!)}`);
      const end = rows.at(-1)!;
      const lastOfTable = !list.matches('tbody') || !list.parentElement!.querySelector('tfoot');
      if (lastOfTable && cells(end).some((c) => lineOf(c, 'Bottom')))
        out.push(`${name(card)}: a line below the last row of ${where(end)}`);
    }
  }
  return out;
}
