import { DOCUMENT, inject, provideEnvironmentInitializer } from '@angular/core';

/** Where a control stands: enough to find its neighbour once it is gone. */
interface Place {
  control: HTMLElement;
  list: HTMLElement | null;
  /** Which item of the list, and which control of the item. */
  item: number;
  nth: number;
  card: HTMLElement | null;
}

const LISTS = 'ul, ol, tbody, [data-list]';
const CONTROLS = 'a[href], button, input, select, textarea';

const itemsOf = (list: HTMLElement) => [...list.children] as HTMLElement[];
const controlsOf = (item: HTMLElement) =>
  [...item.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (c) => !c.hasAttribute('disabled') && c.tabIndex >= 0,
  );

function placeOf(control: HTMLElement): Place {
  const list = control.closest<HTMLElement>(LISTS);
  const item = list ? itemsOf(list).findIndex((i) => i.contains(control)) : -1;
  return {
    control,
    list,
    item,
    nth: item < 0 ? -1 : controlsOf(itemsOf(list!)[item]!).indexOf(control),
    card: control.closest<HTMLElement>('ui-card'),
  };
}

/** The same control of the next item, else of the one before, else the heading of the card or of the screen. */
export function neighbourOf(place: Place, root: ParentNode): HTMLElement | null {
  if (place.list?.isConnected && place.nth >= 0) {
    const items = itemsOf(place.list);
    for (const item of [items[place.item], items[Math.min(place.item, items.length) - 1]]) {
      const controls = item ? controlsOf(item) : [];
      const found = controls[place.nth] ?? controls.at(-1);
      if (found) return found;
    }
  }
  const heading = place.card?.isConnected ? place.card.querySelector<HTMLElement>('h2') : null;
  return heading ?? root.querySelector<HTMLElement>('main h1');
}

/** Whether the person last used the keyboard, not a mouse or a finger. */
let keys = false;

/** Puts the focus on something that is not a control, such as a heading, without a visible outline. */
export function focusOn(e: HTMLElement) {
  // Browsers outline whatever a script focuses; without the keyboard it only looks like a mark on the control.
  if (!keys && e.matches(CONTROLS)) {
    e.toggleAttribute('data-quiet', true);
    const loud = () => {
      e.removeAttribute('data-quiet');
      e.removeEventListener('blur', loud);
      e.removeEventListener('keydown', loud);
    };
    e.addEventListener('blur', loud);
    e.addEventListener('keydown', loud);
  }
  if (e.tabIndex < 0 && !e.matches(CONTROLS)) e.tabIndex = -1;
  e.focus({ preventScroll: !e.matches(CONTROLS) });
}

/**
 * When what had the focus goes away, for example a removed item, the browser drops the focus to the top of the
 * page. This puts it where one would go on: for every list of the app, also when a dialog asked first.
 */
export const provideFocus = () =>
  provideEnvironmentInitializer(() => {
    const doc = inject(DOCUMENT);
    doc.addEventListener('keydown', () => (keys = true), true);
    doc.addEventListener('pointerdown', () => (keys = false), true);
    /** The last place in the page, and the last one anywhere, which may be in a dialog. */
    let page: Place | null = null;
    let last: Place | null = null;
    doc.addEventListener('focusin', (e) => {
      if (!(e.target instanceof HTMLElement) || !e.target.matches(CONTROLS)) return;
      // A browser shows only the line of the text cursor, which may leave the rest under the bottom menu.
      if (e.target.matches('textarea')) e.target.scrollIntoView({ block: 'nearest' });
      last = placeOf(e.target);
      if (!e.target.closest('dialog')) page = last;
    });
    let waiting = 0;
    const check = () => {
      waiting = 0;
      if (doc.activeElement && doc.activeElement !== doc.body) return;
      const lost = doc.querySelector('dialog[open]') ? last : page;
      // Still there: the person clicked beside it, which moves the focus to the page on purpose.
      if (!lost || lost.control.isConnected) return;
      const next = neighbourOf(lost, doc);
      page = last = null;
      if (next) focusOn(next);
    };
    // After the lists have drawn themselves anew.
    new MutationObserver(() => {
      if (!waiting && (page ?? last)) waiting = window.setTimeout(check, 60);
    }).observe(doc.body, { childList: true, subtree: true });
  });
