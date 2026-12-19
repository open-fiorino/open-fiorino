import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Buttons that end a form, the main one first. In a dialog they stay in view at its bottom;
 * `class="wide"` stretches them in narrow cards. */
@Component({
  selector: 'ui-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    :host-context(dialog) {
      position: sticky;
      bottom: 0;
      z-index: 2;
      margin: 0 calc(-1 * var(--dialog-pad)) calc(-1 * var(--dialog-pad));
      padding: 14px var(--dialog-pad) calc(14px + env(safe-area-inset-bottom));
      border-top: 1px solid var(--line);
      background: var(--card);
    }
    /* Projected children carry the parent's style scope; ::ng-deep is the only way to reach them. */
    :host(.wide) ::ng-deep > * {
      flex: 1;
    }
    @media (max-width: 760px) {
      :host ::ng-deep > [uiButton],
      :host ::ng-deep > button,
      :host ::ng-deep > a {
        flex: 1 1 auto;
      }
    }
  `,
})
export class Actions {}
