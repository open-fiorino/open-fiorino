import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import {
  SortHead,
  Sort,
  Actions,
  Button,
  Fold,
  Details,
  Field,
  Form,
  Icon,
  MoneyPipe,
  Pill,
  Table,
  UiInput,
  UiNumber,
} from '../../ui';
import type { Pit38 } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Losses of the five years before: counted from the history or typed in, and what this year deducts. */
@Component({
  selector: 'app-losses-card',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Fold,
    Details,
    Field,
    Form,
    FormsModule,
    Icon,
    MoneyPipe,
    Pill,
    SortHead,
    Table,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-fold
      [open]="data().losses.length > 0"
      [heading]="'tax.pastLosses' | transloco"
      [lead]="'tax.pastLossesYears' | transloco: { from: data().year - 5, to: data().year - 1 }"
    >
      @if (data().losses.length) {
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="year">{{ 'common.year' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="amount">{{ 'tax.loss' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="left">{{ 'tax.left' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="used">{{ 'tax.deducted' | transloco }}</th>
                <th scope="col">
                  <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              @for (l of sort.rows(data().losses); track l.year) {
                <tr>
                  <td class="lead">
                    {{ l.year }}
                    <ui-pill>{{
                      l.source === 'manual' ? ('tax.typed' | transloco) : ('tax.counted' | transloco)
                    }}</ui-pill>
                  </td>
                  <td class="right num nowrap" [attr.data-label]="'tax.loss' | transloco">
                    {{ l.amount | money }}
                  </td>
                  <td class="right num nowrap" [attr.data-label]="'tax.left' | transloco">
                    {{ l.left | money }}
                  </td>
                  <td class="right num nowrap" [attr.data-label]="'tax.deducted' | transloco">
                    {{ l.used | money }}
                  </td>
                  <td class="right no-print">
                    @if (l.source === 'manual' && canImport()) {
                      <button
                        uiButton="ghost"
                        type="button"
                        [attr.aria-label]="'tax.removeLossOf' | transloco: { year: l.year }"
                        (click)="remove(l.year)"
                      >
                        <ui-icon name="trash" />
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      } @else {
        <p class="meta">{{ 'tax.noLosses' | transloco }}</p>
      }

      @if (canImport()) {
        <form class="no-print" [uiForm]="form" (submitted)="save()">
          <p class="meta">{{ 'tax.addLossHint' | transloco }}</p>
          <div class="form-grid">
            <ui-field [label]="'tax.lossYear' | transloco">
              <select uiInput name="year" [(ngModel)]="lossYear">
                @for (y of lossYears(); track y) {
                  <option [ngValue]="y">{{ y }}</option>
                }
              </select>
            </ui-field>
            <ui-field [label]="'tax.loss' | transloco" [suffix]="'common.currency' | transloco">
              <input
                uiInput
                uiNumber
                name="amount"
                min="0"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="amount"
              />
            </ui-field>
            <ui-field
              [label]="'tax.deductedSoFar' | transloco"
              [suffix]="'common.currency' | transloco"
              [hint]="'tax.returnsBefore' | transloco: { year: data().year }"
            >
              <input
                uiInput
                uiNumber
                name="deducted"
                min="0"
                step="0.01"
                inputmode="decimal"
                [(ngModel)]="deducted"
              />
            </ui-field>
          </div>
          <ui-actions
            ><button uiButton="secondary" [busy]="form.busy()">
              {{ 'tax.saveLoss' | transloco }}
            </button></ui-actions
          >
        </form>
      }

      <ui-details [label]="'tax.lossRules' | transloco">
        <p>
          {{ 'tax.lossRulesText' | transloco }}
        </p>
      </ui-details>
    </ui-fold>
  `,
})
export class LossesCard {
  protected readonly sort = new Sort();
  readonly data = input.required<Pit38>();
  readonly changed = output();
  private readonly api = inject(Api);
  protected readonly canImport = inject(Auth).canImport;
  protected readonly lossYears = computed(() => [1, 2, 3, 4, 5].map((n) => this.data().year - n));
  protected readonly lossYear = linkedSignal(() => this.lossYears()[0]);
  protected readonly amount = signal<number | null>(null);
  protected readonly deducted = signal<number | null>(null);
  protected readonly form = new Submit();

  protected async save() {
    const body = { amount: this.amount(), deducted: this.deducted() ?? 0 };
    if (!(await this.form.run(() => this.api.put(`tax/losses/${this.lossYear()}`, body)))) return;
    this.amount.set(null);
    this.deducted.set(null);
    this.changed.emit();
  }

  protected async remove(year: number) {
    if (await this.form.run(() => this.api.delete(`tax/losses/${year}`))) this.changed.emit();
  }
}
