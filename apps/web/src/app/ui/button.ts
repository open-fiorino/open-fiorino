import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** `<button uiButton>` and `<a uiButton>`: the only buttons in the app. */
@Component({
  selector: 'button[uiButton], a[uiButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  host: { '[class]': '"v-" + uiButton() + (small() ? " small" : "")', '[attr.aria-busy]': 'busy() || null' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 20px;
      border: 1px solid var(--action);
      border-radius: 99px;
      background: linear-gradient(135deg, #33285f, var(--action) 70%);
      color: #fff;
      font-size: 0.9375rem;
      font-weight: 500;
      line-height: 1.2;
      text-decoration: none;
      white-space: nowrap;
    }
    :host:hover {
      background: linear-gradient(135deg, #46387f, #2a2150 70%);
    }
    :host:active {
      transform: scale(0.98);
    }
    :host(.small) {
      min-height: 36px;
      padding: 0 16px;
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
    :host(.v-link) {
      padding: 0;
      border: 0;
      background: none;
      color: var(--text);
      text-decoration: underline;
      text-decoration-color: var(--control);
      text-underline-offset: 3px;
    }
    :host(.v-icon) {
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
    :host([aria-busy]) {
      opacity: 0.7;
      pointer-events: none;
    }
    :host(:disabled) {
      border-color: var(--sunk);
      background: var(--sunk);
      color: #6b667c;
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
