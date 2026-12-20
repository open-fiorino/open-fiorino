import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { PictureOf } from './drawing/pictures';

export type { PictureOf } from './drawing/pictures';

/** Time to draw a picture line by line, in milliseconds. */
const DRAWN_IN = 1700;

/**
 * A drawing whose colours run along the line: badges, the crest, streaks and the welcome page. It is drawn once it
 * comes into view, line by line when `drawn` and the person does not ask for less motion. `label` names it; without
 * one it is decorative. A change of `again` draws it anew.
 */
@Component({
  selector: 'ui-picture',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': 'label() ? "img" : null',
    '[attr.aria-label]': 'label() || null',
    '[attr.aria-hidden]': 'label() ? null : "true"',
    '[style.aspect-ratio]': 'wide() / 200',
  },
  template: '<canvas #sheet></canvas>',
  styles: `
    :host {
      display: block;
      width: 100%;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class Picture {
  readonly of = input.required<PictureOf>();
  readonly label = input('');
  readonly drawn = input(false, { transform: booleanAttribute });
  readonly again = input(0);
  protected readonly wide = () => (this.of().kind === 'pillars' ? 500 : 200);
  private readonly sheet = viewChild.required<ElementRef<HTMLCanvasElement>>('sheet');
  private readonly seen = signal(false);
  private frame = 0;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    if (typeof IntersectionObserver === 'undefined') this.seen.set(true);
    else {
      const view = new IntersectionObserver(
        (all) => {
          if (!all.some((e) => e.isIntersecting)) return;
          this.seen.set(true);
          view.disconnect();
        },
        { rootMargin: '200px' },
      );
      view.observe(host);
      destroy.onDestroy(() => view.disconnect());
    }
    destroy.onDestroy(() => cancelAnimationFrame(this.frame));
    let made = 0;
    effect(() => {
      const [of, again] = [this.of(), this.again()];
      if (!this.seen()) return;
      const moving = (this.drawn() || again > 0) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      const mine = ++made;
      void import('./drawing/pictures').then(({ draw, paint }) => {
        if (mine !== made) return;
        cancelAnimationFrame(this.frame);
        const drawing = draw(of);
        const canvas = this.sheet().nativeElement;
        const x = canvas.getContext('2d');
        if (!x) return;
        const scale = ((host.clientWidth || this.wide()) * (devicePixelRatio || 1)) / this.wide();
        canvas.width = Math.round(this.wide() * scale);
        canvas.height = Math.round(200 * scale);
        const show = (share: number) => {
          x.setTransform(scale, 0, 0, scale, 0, 0);
          x.clearRect(0, 0, this.wide(), 200);
          paint(x, drawing, share);
        };
        if (!moving) return show(1);
        const from = performance.now();
        const step = (now: number) => {
          const share = Math.min(1, (now - from) / DRAWN_IN);
          show(share);
          if (share < 1) this.frame = requestAnimationFrame(step);
        };
        step(from);
      });
    });
  }
}
