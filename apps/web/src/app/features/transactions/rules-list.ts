import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Button, Icon } from '../../ui';
import type { Rule } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** "word → category" rules, each with a remove button when `editable`. */
@Component({
  selector: 'app-rules-list',
  imports: [TranslocoPipe, Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="rows">
      @for (r of rules(); track r.id) {
        <li>
          <span>„{{ r.pattern }}” → {{ r.category }}</span>
          @if (editable()) {
            <button
              uiButton="icon"
              type="button"
              [attr.aria-label]="'transactions.removeRule' | transloco: { pattern: r.pattern }"
              (click)="remove.emit(r.id)"
            >
              <ui-icon name="trash" />
            </button>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr));
      column-gap: 40px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    li span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class RulesList {
  readonly rules = input.required<Rule[]>();
  readonly editable = input(true);
  readonly remove = output<number>();
}
