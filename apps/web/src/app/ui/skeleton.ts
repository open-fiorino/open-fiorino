import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Quiet placeholder while the first answer is on its way. */
@Component({
  selector: 'ui-skeleton',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="visually-hidden" role="status">{{ 'ui.loading' | transloco }}</span>
    @for (w of widths(); track $index) {
      <i [style.width.%]="w"></i>
    }
    @if (block()) {
      <i class="block" [style.height.px]="block()"></i>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
      animation: wait 1.4s ease-in-out 0.3s infinite alternate;
    }
    i {
      height: 18px;
      border-radius: var(--radius-xs);
      background: var(--sunk);
    }
    i:first-of-type {
      height: 26px;
    }
    i.block {
      border-radius: var(--radius);
    }
    @keyframes wait {
      to {
        opacity: 0.45;
      }
    }
  `,
})
export class Skeleton {
  readonly lines = input(3);
  /** Height of a chart or picture below the lines. */
  readonly block = input(0);
  protected readonly widths = computed(() => [38, 64, 52, 70, 58, 66].slice(0, this.lines()));
}
