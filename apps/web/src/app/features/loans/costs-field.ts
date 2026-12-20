import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Button, Field, Icon, UiInput } from '../../ui';
import { type Cost, COST_KINDS, COST_WAYS } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Commissions and insurances of a loan: added to the principal, paid once or every month or year. */
@Component({
  selector: 'app-costs-field',
  host: { 'data-list': '' },
  imports: [TranslocoPipe, Button, Field, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>{{ 'loans.costs' | transloco }}</h3>
    <p class="meta">{{ 'loans.costsText' | transloco }}</p>
    @for (c of costs(); track $index) {
      <div class="line" role="group" [attr.aria-label]="'loans.costNumber' | transloco: { n: $index + 1 }">
        <ui-field [label]="'loans.costKind' | transloco">
          <select
            uiInput
            [name]="'costKind' + $index"
            [ngModel]="c.kind"
            (ngModelChange)="set($index, { kind: $event })"
          >
            @for (k of kinds; track k.value) {
              <option [ngValue]="k.value">{{ k.label }}</option>
            }
          </select>
        </ui-field>
        <ui-field [label]="'loans.costWay' | transloco">
          <select
            uiInput
            [name]="'costWay' + $index"
            [ngModel]="c.way"
            (ngModelChange)="set($index, { way: $event })"
          >
            @for (w of ways; track w.value) {
              <option [ngValue]="w.value">{{ w.label }}</option>
            }
          </select>
        </ui-field>
        <ui-field [label]="'loans.costAmount' | transloco" [suffix]="'common.currency' | transloco">
          <input
            uiInput
            type="number"
            min="0.01"
            step="0.01"
            inputmode="decimal"
            required
            [name]="'costAmount' + $index"
            [ngModel]="c.amount || null"
            (ngModelChange)="set($index, { amount: $event ?? 0 })"
          />
        </ui-field>
        <ui-field [label]="(cyclic(c) ? 'loans.costFrom' : 'loans.costDay') | transloco">
          <input
            uiInput
            type="date"
            required
            [name]="'costDate' + $index"
            [ngModel]="c.date"
            (ngModelChange)="set($index, { date: $event })"
          />
        </ui-field>
        @if (cyclic(c)) {
          <ui-field [label]="'loans.costUntil' | transloco" [hint]="'loans.costUntilHint' | transloco">
            <input
              uiInput
              type="date"
              [name]="'costUntil' + $index"
              [ngModel]="c.until ?? ''"
              (ngModelChange)="set($index, { until: $event || null })"
            />
          </ui-field>
        }
        <button
          uiButton="link"
          [small]="true"
          type="button"
          [attr.aria-label]="'loans.removeCost' | transloco: { n: $index + 1 }"
          (click)="remove($index)"
        >
          <ui-icon name="trash" [size]="16" />{{ 'common.remove' | transloco }}
        </button>
      </div>
    }
    <div class="row">
      <button uiButton="secondary" type="button" (click)="add()">
        <ui-icon name="plus" />{{ 'loans.addCost' | transloco }}
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    h3,
    p {
      margin: 0;
    }
    h3 {
      font-size: var(--type-base);
    }
    .line {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
      align-items: start;
      gap: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--line);
    }
    .line button {
      justify-self: start;
      align-self: end;
    }
  `,
})
export class CostsField {
  readonly costs = model.required<Cost[]>();
  protected readonly kinds = COST_KINDS;
  protected readonly ways = COST_WAYS;

  protected cyclic(c: Cost) {
    return c.way === 'monthly' || c.way === 'yearly';
  }
  protected set(i: number, change: Partial<Cost>) {
    this.costs.update((list) => list.map((c, k) => (k === i ? { ...c, ...change } : c)));
  }
  protected add() {
    this.costs.update((list) => [...list, { kind: 'life', amount: 0, way: 'added', date: '', until: null }]);
  }
  protected remove(i: number) {
    this.costs.update((list) => list.filter((_, k) => k !== i));
  }
}
