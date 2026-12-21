import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from './icon';

/** A jar drawn by hand, filled to its share of the goal; a jar without a goal stands a third full. Decorative. */
@Component({
  selector: 'ui-jar',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<i [style.height.%]="height()"></i><ui-icon name="jar" [size]="64" />`,
  styles: `
    :host {
      position: relative;
      display: block;
      flex: none;
      width: 64px;
      height: 64px;
      color: var(--jar);
    }
    i {
      position: absolute;
      left: 14px;
      right: 14px;
      bottom: 10px;
      border-radius: var(--radius-xs) var(--radius-xs) var(--radius-s) var(--radius-s);
      background: var(--jar-fill);
    }
    ui-icon {
      position: relative;
    }
  `,
})
export class Jar {
  /** Share of the goal, 0 to 1; null without one. */
  readonly level = input<number | null>(null);
  protected readonly height = computed(() => Math.max(0, Math.min(1, this.level() ?? 0.35)) * 56);
}
