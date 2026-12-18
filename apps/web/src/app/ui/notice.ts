import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, type IconName } from './icon';

/** Message tied to a place on the page. */
@Component({
  selector: 'ui-notice',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-icon [name]="icon()" [size]="22" />
    <div><ng-content /></div>`,
  host: { '[class]': 'kind()', '[attr.role]': 'kind() === "error" ? "alert" : "status"' },
  styles: `
    :host {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--info-soft);
      font-size: 0.9375rem;
      line-height: 1.45;
      --mark: var(--info);
    }
    :host(.success) {
      background: var(--ok-soft);
      --mark: var(--ok);
    }
    :host(.warning) {
      background: var(--warn-soft);
      --mark: var(--warn);
    }
    :host(.error) {
      background: var(--err-soft);
      --mark: var(--err);
    }
    ui-icon {
      color: var(--mark);
    }
    div {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class Notice {
  readonly kind = input<'info' | 'success' | 'warning' | 'error'>('info');
  protected readonly icon = computed<IconName>(
    () =>
      ({ info: 'info', success: 'success', warning: 'warning', error: 'warning' })[this.kind()] as IconName,
  );
}
