import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'ui-pill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  host: { '[class]': 'kind()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      border-radius: 99px;
      background: var(--sunk);
      font-size: 0.8125rem;
      font-weight: 600;
      line-height: 1.5;
      white-space: nowrap;
    }
    :host(.ok) {
      background: var(--ok-soft);
      color: var(--ok);
    }
    :host(.warn) {
      background: var(--warn-soft);
      color: var(--warn);
    }
    :host(.err) {
      background: var(--err-soft);
      color: var(--err);
    }
  `,
})
export class Pill {
  readonly kind = input<'neutral' | 'ok' | 'warn' | 'err'>('neutral');
}
