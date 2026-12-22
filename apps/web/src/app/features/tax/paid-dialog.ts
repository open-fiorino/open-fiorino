import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, MoneyPipe, UiInput, UiNumber } from '../../ui';
import type { ReliefAccount } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Deposits of a year typed in from the broker's statement, in place of the ones counted from operations. */
@Component({
  selector: 'app-paid-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, MoneyPipe, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'tax.fixDeposits' | transloco" [(open)]="open">
      @if (account(); as a) {
        <p>
          {{ 'tax.depositsComeTo' | transloco: { name: a.name, year: year() } }}
          <strong>{{ a.counted | money }}</strong>{{ 'tax.depositsMissing' | transloco }}
        </p>
        <form [uiForm]="form" (submitted)="save(amount())">
          <ui-field
            [label]="'tax.depositedIn' | transloco: { year: year() }"
            [suffix]="'common.currency' | transloco"
          >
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
          <ui-actions>
            <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
            @if (a.stated !== null) {
              <button uiButton="secondary" type="button" (click)="save(null)">
                {{ 'tax.countFromOperations' | transloco }}
              </button>
            }
          </ui-actions>
        </form>
      }
    </ui-dialog>
  `,
})
export class PaidDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly account = input<ReliefAccount | null>(null);
  readonly year = input.required<number>();
  readonly open = model(false);
  readonly saved = output();
  protected readonly amount = signal<number | null>(null);

  constructor() {
    effect(() => {
      const a = this.account();
      this.amount.set(a ? (a.stated ?? a.counted) : null);
      this.form.reset();
    });
  }

  protected async save(amount: number | null) {
    const url = `tax/relief/${this.year()}/accounts/${this.account()!.id}`;
    if (!(await this.form.run(() => this.api.put(url, { amount })))) return;
    this.open.set(false);
    this.saved.emit();
  }
}
