import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/**
 * Packs the cards of a grid: each one starts right under the card above it, instead of where the tallest card
 * of the row ends. The order of the cards stays.
 */
@Directive({ selector: '[uiPacked]' })
export class Packed {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const sizes = new ResizeObserver(() => this.pack());
      const watch = () => {
        sizes.disconnect();
        sizes.observe(this.host);
        for (const card of this.host.children) sizes.observe(card);
      };
      const cards = new MutationObserver(watch);
      cards.observe(this.host, { childList: true });
      watch();
      destroy.onDestroy(() => {
        sizes.disconnect();
        cards.disconnect();
      });
    });
  }

  private pack() {
    const host = this.host;
    const cards = [...host.children] as HTMLElement[];
    host.classList.remove('packed');
    for (const c of cards) c.style.gridRowEnd = '';
    const style = getComputedStyle(host);
    const columns = style.gridTemplateColumns.split(' ').length;
    if (columns < 2) return;
    const gap = parseFloat(style.columnGap);
    host.classList.add('packed');
    const heights = cards.map((c) => c.getBoundingClientRect().height);
    cards.forEach((c, i) => (c.style.gridRowEnd = `span ${Math.ceil(heights[i]! + gap)}`));
  }
}
