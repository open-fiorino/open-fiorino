import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from '../../ui';

/** One value of the settings of a pillar: its name and present value; a click opens the window that changes it. */
@Component({
  selector: 'app-setting-row',
  imports: [Icon, NgTemplateOutlet, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editable()) {
      <button type="button" class="row" aria-haspopup="dialog" (click)="opened.emit()">
        <ng-container *ngTemplateOutlet="body" />
        <ui-icon name="right" [size]="18" />
      </button>
    } @else {
      <div class="row">
        <ng-container *ngTemplateOutlet="body" />
      </div>
    }
    <ng-template #body>
      <span class="n"
        >{{ label() }}
        @if (hint()) {
          <small>{{ hint() }}</small>
        }
      </span>
      <span class="v" [class.unset]="!value()">{{ value() || ('settings.notSet' | transloco) }}</span>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      border-top: 1px solid var(--line);
    }
    :host(:first-child) {
      border-top: 0;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 60px;
      padding: 8px 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
    }
    button.row {
      cursor: pointer;
    }
    button.row:hover .n {
      text-decoration: underline;
    }
    button.row:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
      border-radius: var(--radius-s);
    }
    .n {
      flex: 1;
      min-width: 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    small {
      display: block;
      margin-top: 2px;
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 400;
    }
    .v {
      flex: 0 1 auto;
      max-width: 55%;
      color: var(--text-2);
      text-align: right;
      overflow-wrap: anywhere;
    }
    .unset {
      font-style: italic;
    }
    ui-icon {
      flex: none;
      color: var(--text-2);
    }
    @media (max-width: 760px) {
      .row {
        flex-wrap: wrap;
        gap: 2px 14px;
      }
      .v {
        order: 3;
        flex-basis: calc(100% - 32px);
        max-width: none;
        text-align: left;
      }
    }
  `,
})
export class SettingRow {
  readonly label = input.required<string>();
  readonly hint = input('');
  /** Empty: nothing set yet, and the row says so. */
  readonly value = input('');
  /** False for a person who may not change it: the value without a window. */
  readonly editable = input(true);
  readonly opened = output();
}
