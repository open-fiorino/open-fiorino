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
      <span class="v">{{ value() || ('settings.notSet' | transloco) }}</span>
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
    /* The first and the last row lay the room around their words over the card's padding. */
    :host(:first-child) .row {
      margin-top: calc(-1 * var(--out));
    }
    .row {
      margin-bottom: calc(var(--at-end) * -1 * var(--out));
    }
    .row {
      --out: 8px;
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
    .row:not(:has(small)) {
      --out: 18px;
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
      max-width: 50%;
      color: var(--text-2);
      font-size: var(--type-m);
      text-align: right;
      overflow-wrap: anywhere;
    }
    ui-icon {
      flex: none;
      color: var(--text-2);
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
