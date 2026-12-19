import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { donutArcs } from './geometry';

export interface Slice {
  name: string;
  /** Part of the whole, 0 to 1. */
  share: number;
}

/** Parts of a whole as a ring, the biggest first and the darkest. Decorative: the list beside has the numbers. */
@Component({
  selector: 'ui-donut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 120 120" fill="none">
      <circle class="rest" cx="60" cy="60" r="48" />
      @for (a of arcs(); track a.index) {
        <circle
          class="arc"
          cx="60"
          cy="60"
          r="48"
          pathLength="100"
          [attr.stroke-dasharray]="a.length + ' 100'"
          [attr.stroke-dashoffset]="-a.start"
          [style.stroke]="tone(a.index)"
        />
      }
    </svg>
    <span class="center"><ng-content /></span>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      width: 184px;
      max-width: 100%;
    }
    svg {
      display: block;
      width: 100%;
      transform: rotate(-90deg);
    }
    circle {
      stroke-width: 17;
    }
    .rest {
      stroke: var(--sunk);
    }
    .center {
      position: absolute;
      inset: 22%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      line-height: 1.2;
    }
  `,
})
export class Donut {
  readonly slices = input.required<Slice[]>();
  protected readonly arcs = computed(() => donutArcs(this.slices().map((s) => s.share)));
  protected readonly tone = sliceTone;
}

/** Shades of the accent for slices and for the dots of the list beside them. */
export const sliceTone = (i: number) =>
  [
    'var(--accent)',
    'var(--accent-2)',
    'color-mix(in srgb, var(--accent-2) 45%, var(--card))',
    'var(--context)',
  ][Math.min(i, 3)]!;
