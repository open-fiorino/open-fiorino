import { Injectable } from '@angular/core';

/**
 * Says messages to screen readers. A region has to be on the page before its text (WCAG technique ARIA22), so
 * there is one for the page and one in every dialog, as a dialog silences everything outside it.
 */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private readonly page = region();
  private opened = 0;
  private acted = 0;

  constructor() {
    document.body.append(this.page);
    const act = () => (this.acted = performance.now());
    for (const event of ['click', 'keydown', 'submit', 'drop']) document.addEventListener(event, act, true);
  }

  /** A new screen: what it shows from the start is a part of it, not a message. */
  screenOpened() {
    this.opened = performance.now();
  }

  /** Whether the person did something on this screen, so what appears now is likely the answer. */
  afterAction(): boolean {
    return this.acted > this.opened;
  }

  say(text: string) {
    const open = [...document.querySelectorAll<HTMLElement>('dialog[open] [data-announcer]')].at(-1);
    const at = open ?? this.page;
    // The same words twice in a row are said twice only when the region empties in between.
    write(at, '');
    setTimeout(() => write(at, text), 50);
  }
}

const roots = new WeakMap<HTMLElement, ShadowRoot>();
/**
 * The words are on the page already, in the message itself. In a closed root the second copy reaches screen readers
 * and nothing else: not the search of the browser, not a copied page, not a test looking for the message.
 */
function write(region: HTMLElement, text: string) {
  const root = roots.get(region) ?? region.attachShadow({ mode: 'closed' });
  roots.set(region, root);
  root.textContent = text;
  region.dataset['announcer'] = text;
}

function region(): HTMLElement {
  const e = document.createElement('div');
  e.className = 'visually-hidden';
  e.setAttribute('aria-live', 'polite');
  e.dataset['announcer'] = '';
  return e;
}
