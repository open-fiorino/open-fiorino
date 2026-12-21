import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';
import { tr } from '../core/i18n';

/** Explanation or extra data, closed until asked for. At most one per card, at its bottom. */
@Component({
  selector: 'ui-details',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.plain]': 'plain()' },
  template: `
    <details>
      <summary><ui-icon [name]="plain() ? 'chevron' : 'info'" [size]="16" />{{ label() }}</summary>
      <div><ng-content /></div>
    </details>
  `,
  styles: `
    summary {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      margin-left: -8px;
      padding: 0 12px 0 8px;
      border-radius: var(--round);
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 500;
      list-style: none;
      cursor: pointer;
    }
    @media (pointer: coarse) {
      summary {
        min-height: 44px;
      }
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary:hover {
      background: var(--sunk);
      color: var(--text);
    }
    div {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 8px;
      padding: 14px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--bg);
      font-size: var(--type-m);
    }
    :host(.plain) div {
      padding: 8px 0 0;
      border: 0;
      background: none;
    }
    :host(.plain) details[open] ui-icon {
      transform: rotate(180deg);
    }
  `,
})
export class Details {
  /** A table under its chart: no frame of its own. */
  readonly plain = input(false);
  readonly label = input(tr('ui.details'));
}
