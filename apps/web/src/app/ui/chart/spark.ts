import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const [WIDTH, HEIGHT, EDGE] = [70, 36, 3];

/** A line without a scale beside an amount: only how it went, with a dot where it is now. */
@Component({
  selector: 'ui-spark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (points(); as p) {
      <svg viewBox="0 0 70 36" aria-hidden="true">
        <path [attr.d]="'M' + p.join('L')" />
        <circle [attr.cx]="p.at(-1)![0]" [attr.cy]="p.at(-1)![1]" r="2.6" />
      </svg>
    }
  `,
  styles: `
    :host {
      display: block;
      width: 70px;
      height: 36px;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    path {
      fill: none;
      stroke: var(--accent);
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    circle {
      fill: var(--accent);
    }
  `,
})
export class Spark {
  readonly values = input.required<number[]>();
  protected readonly points = computed(() => {
    const list = this.values();
    if (!list.length) return null;
    const [low, high] = [Math.min(...list), Math.max(...list)];
    const step = (WIDTH - 2 * EDGE) / Math.max(1, list.length - 1);
    return list.map((v, i) => [
      +(list.length === 1 ? WIDTH - EDGE : EDGE + i * step).toFixed(1),
      +(high === low ? HEIGHT / 2 : HEIGHT - EDGE - ((v - low) / (high - low)) * (HEIGHT - 2 * EDGE)).toFixed(
        1,
      ),
    ]);
  });
}
