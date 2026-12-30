import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon, type IconName } from '../ui';

/**
 * An action in the row under the band, always with its icon and name. `appMain` is the one main action of a screen:
 * dark, last at the right on a computer and first on a phone. `appMore` is any other, with a border.
 */
@Component({
  selector: 'button[appMain], a[appMain], button[appMore], a[appMore]',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-icon [name]="icon()" /><span>{{ label() }}</span>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      gap: 8px;
      max-width: 100%;
      min-height: 42px;
      padding: 0 16px;
      border: 1px solid var(--line);
      border-radius: var(--radius-s);
      background: var(--card);
      color: var(--text);
      font-size: var(--type-m);
      font-weight: 500;
      line-height: 1.2;
      text-decoration: none;
      white-space: nowrap;
    }
    :host:hover {
      border-color: var(--control);
      background: var(--bg);
    }
    :host:active {
      transform: scale(0.98);
    }
    :host([appMain]) {
      border-color: var(--action);
      background: var(--action);
      color: #fff;
      font-palette: --amount-on-dark;
    }
    :host([appMain]:hover) {
      background: var(--action-hover);
    }
    ui-icon {
      flex: none;
    }
    @media (max-width: 960px) {
      :host {
        min-height: 46px;
        padding: 6px 12px;
        white-space: normal;
        text-align: center;
      }
      :host([appMain]) {
        order: -1;
      }
    }
    @media (pointer: coarse) {
      :host {
        min-height: 46px;
      }
    }
    @media print {
      :host {
        display: none;
      }
    }
  `,
})
export class HeaderAction {
  readonly icon = input.required<IconName>();
  readonly label = input.required<string>();
}
