import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

/** Checkbox with its label and an optional hint below. */
@Component({
  selector: 'ui-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label>
      <input
        type="checkbox"
        [checked]="checked()"
        [disabled]="disabled()"
        #box
        (change)="checked.set(box.checked)"
      />
      <span>
        {{ label() }}
        @if (hint()) {
          <small>{{ hint() }}</small>
        }
      </span>
    </label>
  `,
  styles: `
    label {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      min-height: 44px;
      margin-bottom: calc(var(--at-end) * -10px);
      padding-block: 10px;
      cursor: pointer;
    }
    input {
      flex: none;
      width: 20px;
      height: 20px;
      margin: 1px 0 0;
      accent-color: var(--action);
    }
    label:has(input:disabled) {
      cursor: default;
    }
    small {
      display: block;
      margin-top: 2px;
      color: var(--text-2);
      font-size: var(--type-s);
    }
  `,
})
export class Check {
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly checked = model(false);
  readonly disabled = input(false);
}
