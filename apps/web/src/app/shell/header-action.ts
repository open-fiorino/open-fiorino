import { ChangeDetectionStrategy, Component, ElementRef, inject, input } from '@angular/core';
import { Icon, type IconName } from '../ui';

/**
 * An action in the header of a screen. `appMain` is its one main action: a glass button on the right, on a phone
 * only the icon. `appMore` is any other: a row of the menu beside it, or an icon when it is the only one.
 */
@Component({
  selector: 'button[appMain], a[appMain], button[appMore], a[appMore]',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-icon [name]="icon()" /><span>{{ label() }}</span>`,
  host: { '[attr.title]': 'label()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 8px;
      border: 0;
      background: none;
      font-size: var(--type-m);
      text-decoration: none;
      white-space: nowrap;
    }
    :host([appMain]),
    :host-context(.alone) {
      justify-content: center;
      min-width: 42px;
      height: 42px;
      border: 1px solid var(--glass-edge);
      border-radius: var(--round);
      background: var(--glass);
      box-shadow: inset 0 1px 0 var(--glass-edge);
      color: #fff;
      font-weight: 500;
      backdrop-filter: blur(14px) saturate(1.7);
    }
    :host([appMain]) {
      padding: 0 18px 0 14px;
    }
    :host-context(.alone) {
      padding: 0;
    }
    :host([appMain]:hover),
    :host-context(.alone):hover {
      background: var(--glass-hover);
    }
    :host([appMain]:focus-visible),
    :host-context(.alone):focus-visible {
      outline-color: #fff;
    }
    :host-context(.alone) span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    :host-context([popover]) {
      width: 100%;
      min-height: 44px;
      padding: 0 12px;
      border-radius: var(--radius-s);
      text-align: left;
    }
    :host-context([popover]):hover {
      background: var(--sunk);
    }
    :host-context([popover]) ui-icon {
      color: var(--text-2);
    }
    @media (max-width: 760px) {
      :host([appMain]) {
        padding: 0;
      }
      :host([appMain]) span {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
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
  readonly main = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.hasAttribute('appMain');
}
