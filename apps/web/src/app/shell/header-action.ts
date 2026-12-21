import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal } from '@angular/core';
import { glass, Icon, type IconName } from '../ui';

/**
 * An action in the header of a screen. `appMain` is its one main action: a glass button on the right, on a phone
 * and in a window under 1240 px only the icon. `appMore` is any other: a row of the menu beside it, or an icon when it is the only one.
 */
@Component({
  selector: 'button[appMain], a[appMain], button[appMore], a[appMore]',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-icon [name]="icon()" /><span>{{ label() }}</span>`,
  host: { '[attr.title]': 'label()', '[class.alone]': 'alone()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 8px;
      font-size: var(--type-m);
      text-decoration: none;
      white-space: nowrap;
    }
    :host(.glass) {
      justify-content: center;
      min-width: 42px;
      height: 42px;
      padding: 0;
      font-weight: 500;
    }
    :host([appMain]) {
      padding: 0 18px 0 14px;
    }
    :host(.glass:hover) {
      background: var(--glass-hover);
    }
    :host(.glass:focus-visible) {
      outline-color: #fff;
    }
    :host(.alone) span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    :host-context([popover]) {
      border: 0;
      background: none;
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
    @media (max-width: 760px), (min-width: 961px) and (max-width: 1240px) {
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
    @media (min-width: 961px) {
      :host(.glass) {
        min-width: 38px;
        height: 38px;
      }
    }
    @media (pointer: coarse) {
      :host(.glass) {
        min-width: 44px;
        height: 44px;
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly main = this.host.hasAttribute('appMain');
  /** The only one beside the main action: an icon on the band, not a row of the menu. Set by the header. */
  readonly alone = signal(false);

  constructor() {
    glass(this.host, 'dark', () => this.main || this.alone());
  }
}
