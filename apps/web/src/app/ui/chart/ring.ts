import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';

export interface RingSlice {
  key: string;
  name: string;
  /** Part of the whole, 0 to 1. */
  share: number;
  color: string;
}

const OUT = 100;
const IN = 64;
/** Half of the white gap between slices, in radians. */
const GAP = 0.012;

/**
 * Parts of a whole as a ring in colours of their own, in the order given. A click picks one and fades the others; the
 * list beside does the same for a keyboard and has the numbers, so the ring itself is a picture.
 */
@Component({
  selector: 'ui-ring',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 220 220" role="img" [attr.aria-label]="label()" [class.picking]="picked() !== null">
      @for (a of arcs(); track a.key) {
        <path
          [attr.d]="a.d"
          [style.fill]="a.color"
          [class.on]="a.key === picked()"
          (click)="picked.set(a.key === picked() ? null : a.key)"
        />
      }
    </svg>
    <span class="center"><ng-content /></span>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      width: 240px;
      max-width: 100%;
    }
    svg {
      display: block;
      width: 100%;
    }
    path {
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .picking path:not(.on) {
      opacity: 0.28;
    }
    .center {
      position: absolute;
      inset: 22%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1.25;
      text-align: center;
      pointer-events: none;
    }
  `,
})
export class Ring {
  readonly slices = input.required<RingSlice[]>();
  readonly label = input.required<string>();
  readonly picked = model<string | null>(null);

  protected readonly arcs = computed(() => {
    let at = -Math.PI / 2;
    const point = (r: number, a: number) =>
      `${(110 + r * Math.cos(a)).toFixed(2)} ${(110 + r * Math.sin(a)).toFixed(2)}`;
    return this.slices()
      .filter((s) => s.share > 0)
      .map((s) => {
        // A whole ring would begin where it ends and draw nothing.
        const width = Math.min(s.share, 0.9999) * Math.PI * 2;
        const gap = Math.min(GAP, width / 4);
        const [from, to] = [at + gap, at + width - gap];
        at += width;
        const large = to - from > Math.PI ? 1 : 0;
        const d = `M${point(OUT, from)}A${OUT} ${OUT} 0 ${large} 1 ${point(OUT, to)}L${point(IN, to)}A${IN} ${IN} 0 ${large} 0 ${point(IN, from)}Z`;
        return { ...s, d };
      });
  });
}
