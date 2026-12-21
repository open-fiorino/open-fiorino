import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';

/** A card that waits folded under its title: something rarely needed. Open it with `open` when it holds data. */
@Component({
  selector: 'ui-fold',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details [open]="open()">
      <summary>
        <span>
          <h2>{{ heading() }}</h2>
          @if (lead()) {
            <span class="meta">{{ lead() }}</span>
          }
        </span>
        <ui-icon name="chevron" [size]="20" />
      </summary>
      <div><ng-content /></div>
    </details>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
    }
    summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 64px;
      padding: 12px 24px;
      border-radius: inherit;
      list-style: none;
      cursor: pointer;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary:hover {
      background: var(--bg);
    }
    summary > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    summary ui-icon {
      flex: none;
      color: var(--text-2);
    }
    details[open] summary ui-icon {
      transform: rotate(180deg);
    }
    div {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 4px 24px 24px;
    }
    @media (max-width: 760px) {
      summary {
        padding-inline: 16px;
      }
      div {
        padding: 4px 16px 16px;
      }
    }
  `,
})
export class Fold {
  readonly heading = input.required<string>();
  readonly lead = input('');
  readonly open = input(false);
}
