import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';

/** Explanation or extra data, closed until asked for. At most one per card, at its bottom. */
@Component({
  selector: 'ui-details',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details>
      <summary><ui-icon name="info" [size]="16" />{{ label() }}</summary>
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
      border-radius: 99px;
      color: var(--text-2);
      font-size: 0.875rem;
      font-weight: 600;
      list-style: none;
      cursor: pointer;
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
      border-radius: 12px;
      background: var(--bg);
      font-size: 0.875rem;
    }
  `,
})
export class Details {
  readonly label = input('Szczegóły');
}
