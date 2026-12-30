import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** `<button uiButton>` and `<a uiButton>`: the only buttons in the app. */
@Component({
  selector: 'button[uiButton], a[uiButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  host: { '[class]': '"v-" + uiButton() + (small() ? " small" : "")', '[attr.aria-busy]': 'busy() || null' },
  styles: `
    :host {
      --h: 42px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 42px;
      padding: 0 16px;
      border: 1px solid var(--action);
      border-radius: var(--radius-s);
      background: var(--action);
      color: #fff;
      font-size: var(--type-m);
      font-weight: 500;
      line-height: 1.2;
      text-decoration: none;
      white-space: nowrap;
    }
    :host:hover {
      background: var(--action-hover);
    }
    :host:active {
      transform: scale(0.98);
    }
    :host(.v-primary) {
      font-palette: --amount-on-dark;
    }
    :host(.small) {
      --h: 36px;
      min-height: 36px;
      padding: 0 12px;
    }
    /* A long name may take two lines where there is no more room, such as with enlarged text. */
    :host(.wraps) {
      max-width: 100%;
      padding-block: 6px;
      white-space: normal;
    }
    :host(.v-secondary) {
      border-color: var(--line);
      background: var(--card);
      color: var(--text);
    }
    :host(.v-secondary:hover) {
      border-color: var(--control);
      background: var(--bg);
    }
    /* At the end of a card the words of a link stand at its padding; the target keeps its height. */
    :host(.v-link) {
      margin-bottom: calc(var(--at-end) * (1lh - var(--h)) / 2);
      padding: 0;
      border: 0;
      background: none;
      color: var(--text);
      text-decoration: underline;
      text-decoration-color: var(--control);
      text-underline-offset: 3px;
    }
    /* Beside a card title the text sets the height of the line. */
    :host(.v-link[uiCardActions]) {
      margin-block: -9px;
    }
    :host(.v-icon) {
      flex: none;
      width: 40px;
      min-height: 40px;
      padding: 0;
      border-color: transparent;
      background: none;
      color: var(--text-2);
    }
    :host(.v-icon:hover) {
      background: var(--sunk);
      color: var(--text);
    }
    :host(.v-danger) {
      border-color: var(--err);
      background: var(--card);
      color: var(--err);
    }
    :host(.v-danger:hover) {
      background: var(--err-soft);
    }
    /* A thumb needs more than a pointer. */
    @media (pointer: coarse) {
      :host,
      :host(.small),
      :host(.v-link) {
        --h: 44px;
        min-height: 44px;
      }
      :host(.v-icon) {
        width: 44px;
        min-height: 44px;
      }
      :host(.v-link[uiCardActions]) {
        margin-block: -13px;
      }
    }
    :host([aria-busy]) {
      opacity: 0.7;
      pointer-events: none;
    }
    :host(:disabled) {
      border-color: var(--sunk);
      background: var(--sunk);
      color: var(--text-2);
      cursor: not-allowed;
      transform: none;
    }
  `,
})
export class Button {
  readonly uiButton = input<'primary' | 'secondary' | 'link' | 'icon' | 'danger', string>('primary', {
    transform: (v) => (v || 'primary') as 'primary',
  });
  readonly small = input(false);
  readonly busy = input(false);
}
