import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';
import type { SceneName } from './drawing/scenes';

export type { SceneName } from './drawing/scenes';

interface Paths {
  fill: string[];
  lines: string[];
}

/**
 * A picture drawn by hand, in the accent of its pillar, navy outside them: for empty places, answers and first steps. Decorative: the
 * words beside say the same. The drawings come in a file of their own, and their place is kept until then.
 */
@Component({
  selector: 'ui-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.width.px]': 'size()' },
  template: `<svg
    viewBox="0 0 200 200"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    @if (paths(); as p) {
      <g stroke-width="2.4" opacity="0.4">
        @for (d of p.fill; track $index) {
          <path [attr.d]="d" />
        }
      </g>
      <g stroke-width="6">
        @for (d of p.lines; track $index) {
          <path [attr.d]="d" />
        }
      </g>
    }
  </svg>`,
  styles: `
    :host {
      display: block;
      color: var(--accent);
      max-width: 100%;
      aspect-ratio: 1;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
  `,
})
export class Scene {
  readonly name = input.required<SceneName>();
  readonly size = input(160);
  protected readonly paths = signal<Paths | null>(null);

  constructor() {
    effect(() => {
      const name = this.name();
      void import('./drawing/scene-paths').then((m) => {
        if (name === this.name()) this.paths.set(m.scenePaths(name));
      });
    });
  }
}
