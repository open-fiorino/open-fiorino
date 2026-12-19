import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Button } from './button';
import { Field, UiInput } from './field';
import { Icon } from './icon';
import { TranslocoPipe } from '@jsverse/transloco';

/** One search field and an "Zaawansowane filtry" button; the filters themselves go inside. */
@Component({
  selector: 'ui-filter-bar',
  imports: [TranslocoPipe, Button, Field, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <ui-field [label]="label()"><input uiInput type="search" [(ngModel)]="text" /></ui-field>
      <button uiButton="secondary" type="button" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        <ui-icon name="filter" /><span>{{
          'ui.advancedFilters' | transloco: { more: active() ? ' (' + active() + ')' : '' }
        }}</span>
      </button>
    </div>
    @if (open()) {
      <div class="form-grid">
        <ng-content />
        @if (active()) {
          <button uiButton="link" type="button" (click)="cleared.emit()">
            {{ 'common.clearFilters' | transloco }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .bar {
      display: flex;
      gap: 8px;
    }
    .bar ui-field {
      flex: 1;
    }
    .bar button {
      min-height: 54px;
    }
    @media (max-width: 760px) {
      .bar span {
        position: absolute;
        width: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
    }
  `,
})
export class FilterBar {
  readonly label = input.required<string>();
  readonly text = model('');
  readonly open = model(false);
  /** How many advanced filters are set. */
  readonly active = input(0);
  readonly cleared = output();
}
