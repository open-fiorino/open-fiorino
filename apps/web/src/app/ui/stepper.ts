import { ChangeDetectionStrategy, Component, input, model, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { FormsModule } from '@angular/forms';
import { UiNumber } from './number-input';

let count = 0;

/**
 * An amount in zloty typed or changed by steps; on a phone only typed. Empty is null. An amount that reads two
 * ways keeps the value from before typing and asks below the field.
 */
@Component({
  selector: 'ui-stepper',
  imports: [FormsModule, UiNumber, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="box">
      <button type="button" [attr.aria-label]="'ui.less' | transloco: { label: label() }" (click)="move(-1)">
        −
      </button>
      <input
        uiNumber
        min="0"
        step="0.01"
        inputmode="decimal"
        placeholder="0"
        #field="uiNumber"
        [id]="id"
        [attr.aria-label]="label()"
        [attr.aria-invalid]="field.question() ? true : null"
        [attr.aria-describedby]="field.question() ? id + '-note' : null"
        [ngModel]="value()"
        (ngModelChange)="set($event)"
        (focus)="before = value()"
      />
      <span aria-hidden="true">{{ 'common.currency' | transloco }}</span>
      <button type="button" [attr.aria-label]="'ui.more' | transloco: { label: label() }" (click)="move(1)">
        +
      </button>
    </div>
    @if (field.question(); as q) {
      <p class="error" role="alert" [id]="id + '-note'">{{ q }}</p>
    }
  `,
  styles: `
    :host {
      display: inline-grid;
      flex: none;
    }
    .box {
      display: flex;
      justify-self: start;
      align-items: center;
      border: 1px solid var(--field);
      border-radius: var(--radius-s);
      background: var(--card);
    }
    .box:focus-within {
      border-color: var(--focus);
      box-shadow: 0 0 0 1px var(--focus);
    }
    :host:has([aria-invalid]) .box {
      border-color: var(--err);
    }
    .error {
      max-width: 240px;
      margin: 4px 0 0;
      color: var(--err);
      font-size: var(--type-s);
    }
    button {
      width: 38px;
      height: 42px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text);
      font-size: var(--type-l);
    }
    button:hover {
      background: var(--sunk);
    }
    input {
      width: 84px;
      height: 42px;
      padding: 0;
      border: 0;
      outline: 0;
      background: none;
      font-variant-numeric: tabular-nums;
      text-align: right;
      appearance: textfield;
    }
    input::-webkit-inner-spin-button {
      display: none;
    }
    span {
      padding-left: 5px;
      color: var(--text-2);
    }
    @media (max-width: 760px) {
      button {
        display: none;
      }
      input {
        width: 76px;
        height: 44px;
      }
      span {
        padding-right: 12px;
      }
    }
  `,
})
export class Stepper {
  readonly label = input.required<string>();
  readonly value = model<number | null>(null);
  readonly step = input(50);
  private readonly number = viewChild.required(UiNumber);
  protected readonly id = `stepper-${++count}`;

  protected before: number | null = null;

  protected set(v: number | null) {
    if (v === null && this.number().question()) {
      this.value.set(this.before);
      return;
    }
    this.value.set(v === null || !Number.isFinite(v) ? null : Math.max(0, Math.round(v * 100) / 100));
  }
  protected move(n: number) {
    this.set((this.value() ?? 0) + n * this.step());
  }
}
