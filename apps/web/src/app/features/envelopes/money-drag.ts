import { Directive, ElementRef, inject, output } from '@angular/core';

/** Further than this a press is a drag, not a click. */
const START = 7;
/** Near the edge of the window the page scrolls along. */
const EDGE = 60;

/**
 * Drags tiles with a mouse: from an element with `data-src` to another with `data-dst`. A finger scrolls the page
 * instead and a keyboard cannot drag, so both have the button "Przenieś pieniądze".
 */
@Directive({
  selector: '[appMoneyDrag]',
  host: {
    '(pointerdown)': 'press($event)',
    '(document:pointermove)': 'drag && move($event)',
    '(document:pointerup)': 'drag && drop($event)',
    '(document:pointercancel)': 'drag && stop()',
    '(document:keydown.escape)': 'drag && stop()',
  },
})
export class MoneyDrag {
  readonly moved = output<{ from: string; to: string }>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected drag: {
    key: string;
    tile: HTMLElement;
    x: number;
    y: number;
    ghost: HTMLElement | null;
  } | null = null;

  constructor() {
    // The click that ends a drag must not open the tile under it.
    this.host.addEventListener(
      'click',
      (e) => {
        if (!this.justDropped) return;
        this.justDropped = false;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
  }
  private justDropped = false;

  protected press(e: PointerEvent) {
    this.justDropped = false;
    const tile = (e.target as Element).closest<HTMLElement>('[data-src]');
    if (tile && e.pointerType === 'mouse' && e.button === 0)
      this.drag = { key: tile.dataset['src']!, tile, x: e.clientX, y: e.clientY, ghost: null };
  }

  protected move(e: PointerEvent) {
    const d = this.drag!;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START) return;
      const r = d.tile.getBoundingClientRect();
      d.ghost = d.tile.cloneNode(true) as HTMLElement;
      d.ghost.classList.add('ghost');
      d.ghost.setAttribute('aria-hidden', 'true');
      d.ghost.removeAttribute('data-dst');
      Object.assign(d.ghost.style, { width: `${r.width}px`, height: `${r.height}px` });
      [d.x, d.y] = [d.x - r.left, d.y - r.top];
      this.host.append(d.ghost);
      d.tile.classList.add('dragged');
    }
    e.preventDefault();
    getSelection()?.removeAllRanges();
    Object.assign(d.ghost.style, { left: `${e.clientX - d.x}px`, top: `${e.clientY - d.y}px` });
    if (e.clientY < EDGE) scrollBy(0, -14);
    else if (e.clientY > innerHeight - EDGE) scrollBy(0, 14);
    const over = this.target(e);
    for (const t of this.host.querySelectorAll('.aim')) if (t !== over) t.classList.remove('aim');
    over?.classList.add('aim');
  }

  protected drop(e: PointerEvent) {
    const d = this.drag!;
    const over = d.ghost ? this.target(e) : null;
    this.justDropped = !!d.ghost;
    if (this.justDropped) setTimeout(() => (this.justDropped = false));
    this.stop();
    if (over) this.moved.emit({ from: d.key, to: over.dataset['dst']! });
  }

  protected stop() {
    this.drag?.ghost?.remove();
    for (const t of this.host.querySelectorAll('.aim, .dragged')) t.classList.remove('aim', 'dragged');
    this.drag = null;
  }

  private target(e: PointerEvent) {
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-dst]');
    return t && t.dataset['dst'] !== this.drag?.key ? t : null;
  }
}
