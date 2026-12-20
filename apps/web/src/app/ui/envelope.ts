import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';

interface Paths {
  fill: string[];
  lines: string[];
}

/**
 * An envelope drawn by hand, hatched up to what is left of its plan. Empty it has no hatching; over the plan it is
 * full and red.
 */
@Component({
  selector: 'ui-envelope',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.over]': 'over()' },
  template: `
    <svg
      viewBox="16 46 168 130"
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      @if (paths(); as p) {
        <g stroke-width="2.4" opacity="0.5">
          @for (d of p.fill; track $index) {
            <path [attr.d]="d" />
          }
        </g>
        <g stroke-width="5">
          @for (d of p.lines; track $index) {
            <path [attr.d]="d" />
          }
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      aspect-ratio: 168 / 130;
      color: var(--accent);
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    :host(.over) {
      color: var(--err);
    }
  `,
})
export class Envelope {
  /** Share of the plan still left, 0 to 1. */
  readonly level = input(0);
  readonly over = input(false);
  protected readonly paths = signal<Paths | null>(null);

  constructor() {
    effect(() => {
      const level = this.over() ? 1 : this.level();
      void import('./drawing/scene-paths').then((m) => {
        if (level === (this.over() ? 1 : this.level())) this.paths.set(m.envelopePaths(level));
      });
    });
  }
}
