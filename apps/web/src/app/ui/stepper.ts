import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { FormsModule } from '@angular/forms';
import { UiNumber } from './number-input';

/** An amount in zloty typed or changed by steps; on a phone only typed. Empty is null. */
@Component({
  selector: 'ui-stepper',
  imports: [FormsModule, UiNumber, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" [attr.aria-label]="'ui.less' | transloco: { label: label() }" (click)="move(-1)">
      −
    </button>
    <input
      uiNumber
      min="0"
      step="0.01"
      inputmode="decimal"
      placeholder="0"
      [attr.aria-label]="label()"
      [ngModel]="value()"
      (ngModelChange)="set($event)"
    />
    <span aria-hidden="true">{{ 'common.currency' | transloco }}</span>
    <button type="button" [attr.aria-label]="'ui.more' | transloco: { label: label() }" (click)="move(1)">
      +
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      border: 1px solid var(--field);
      border-radius: var(--radius-s);
      background: var(--card);
    }
    :host(:focus-within) {
      border-color: var(--focus);
      box-shadow: 0 0 0 1px var(--focus);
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

  protected set(v: number | null) {
    this.value.set(v === null || !Number.isFinite(v) ? null : Math.max(0, Math.round(v * 100) / 100));
  }
  protected move(n: number) {
    this.set((this.value() ?? 0) + n * this.step());
  }
}
