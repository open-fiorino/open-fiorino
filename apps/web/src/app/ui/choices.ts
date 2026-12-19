import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import type { Option } from './segmented';

/**
 * A few things to switch between, each a tile with its name and a line of detail under it (`note`).
 * Tiles wrap; on phones each takes the full width. Extra buttons, such as "add", go inside.
 */
@Component({
  selector: 'ui-choices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" [attr.aria-label]="label()">
      @for (o of options(); track o.value) {
        <button type="button" [attr.aria-pressed]="o.value === value()" (click)="value.set(o.value)">
          <strong>{{ o.label }}</strong>
          @if (o.note) {
            <span>{{ o.note }}</span>
          }
        </button>
      }
      <ng-content />
    </div>
  `,
  styles: `
    div {
      display: flex;
      flex-wrap: wrap;
      align-items: stretch;
      gap: 12px;
    }
    button {
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-width: 0;
      max-width: 100%;
      min-height: 64px;
      padding: 10px 18px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      line-height: 1.3;
      text-align: left;
      overflow-wrap: anywhere;
    }
    button:hover {
      border-color: var(--control);
    }
    button[aria-pressed='true'] {
      border-color: var(--action);
      box-shadow: inset 0 0 0 1px var(--action);
    }
    span {
      color: var(--text-2);
      font-size: var(--type-m);
    }
    /* Projected children carry the parent's style scope; ::ng-deep is the only way to reach them. */
    div > ::ng-deep [uiButton] {
      min-height: 64px;
      border-radius: var(--radius);
    }
    @media (max-width: 760px) {
      button,
      div > ::ng-deep [uiButton] {
        flex: 1 1 100%;
      }
    }
  `,
})
export class Choices<T> {
  readonly options = input.required<Option<T>[]>();
  readonly value = model.required<T>();
  readonly label = input.required<string>();
}
