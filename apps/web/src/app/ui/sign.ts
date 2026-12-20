import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type SignName, signPaths } from './drawing/sign';

/** A little house for what is of the home, or a padlock for what is private; `circled` on a badge, plain beside a name. */
@Component({
  selector: 'ui-sign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 32 32"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    @if (circled()) {
      <path class="paper" [attr.d]="paths().fill" />
      <path stroke-width="1.3" [attr.d]="paths().circle" />
    }
    <path [attr.stroke-width]="circled() ? 1.8 : 2.9" [attr.d]="paths().lines" />
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      color: var(--text);
    }
    .paper {
      fill: var(--card);
      stroke: none;
    }
  `,
})
export class Sign {
  readonly name = input.required<SignName>();
  readonly circled = input(false, { transform: booleanAttribute });
  readonly size = input(16);
  protected readonly paths = computed(() => signPaths(this.name(), this.circled()));
}
