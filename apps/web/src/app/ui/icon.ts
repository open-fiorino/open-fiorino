import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { iconPath } from './drawing/icon-path';
import type { IconName } from './drawing/icons';

export type { IconName } from './drawing/icons';

/** An icon of the app, drawn by hand (`drawing/icons.ts`), in the colour of the text. */
@Component({
  selector: 'ui-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    [attr.stroke-width]="name() === 'more' ? 3 : 1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path [attr.d]="path()" />
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(18);
  protected readonly path = computed(() => iconPath(this.name()));
}
