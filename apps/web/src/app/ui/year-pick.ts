import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Field, UiInput } from './field';
import { type Option, Segmented } from './segmented';

/** Side by side they still fit a card. */
const FEW = 5;

/** The year a card shows: side by side while there are few, a list with more. */
@Component({
  selector: 'ui-year-pick',
  imports: [Field, FormsModule, Segmented, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (options().length > few) {
      <ui-field [label]="'common.year' | transloco">
        <select uiInput [ngModel]="value()" (ngModelChange)="value.set($event)">
          @for (o of options(); track o.value) {
            <option [ngValue]="o.value">{{ o.label }}</option>
          }
        </select>
      </ui-field>
    } @else if (options().length > 1) {
      <ui-segmented [label]="'common.year' | transloco" [options]="options()" [(value)]="value" />
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    ui-field {
      width: 180px;
    }
  `,
})
export class YearPick<T> {
  protected readonly few = FEW;
  readonly options = input.required<Option<T>[]>();
  readonly value = model.required<T>();
}
