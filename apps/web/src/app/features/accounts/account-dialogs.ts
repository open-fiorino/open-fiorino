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
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import { Actions, Button, Dialog, Field, Form, UiInput, UiNumber } from '../../ui';
import type { BankAccount } from '../transactions/model';

/** The balance of an account from the bank, at the end of a chosen day; the rest is counted from transactions. */
@Component({
  selector: 'app-balance-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, TranslocoPipe, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'accounts.balanceOf' | transloco: { name: account().name }" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <p class="meta">{{ 'transactions.setBalanceText' | transloco: { name: account().name } }}</p>
        <div class="form-grid">
          <ui-field
            [label]="'transactions.balance' | transloco"
            [suffix]="account().currency === 'PLN' ? ('common.currency' | transloco) : account().currency"
          >
            <input
              uiInput
              name="balance"
              uiNumber
              inputmode="decimal"
              step="0.01"
              required
              [(ngModel)]="balance"
            />
          </ui-field>
          <ui-field [label]="'transactions.asOfDay' | transloco"
            ><input uiInput name="balanceDate" type="date" required [(ngModel)]="date"
          /></ui-field>
        </div>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'transactions.saveBalance' | transloco }}</button>
          <button uiButton="link" type="button" (click)="open.set(false)">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class BalanceDialog {
  private readonly api = inject(Api);
  readonly account = input.required<BankAccount>();
  readonly open = model(false);
  readonly saved = output();
  protected readonly form = new Submit();
  protected readonly balance = signal<number | null>(null);
  protected readonly date = signal(today());

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.balance.set(this.account().balance);
      this.date.set(today());
      this.form.reset();
    });
  }

  protected async save() {
    const body = { balance: Number(this.balance()), balanceDate: this.date() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${this.account().id}`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

/** A new name of an account. */
@Component({
  selector: 'app-name-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'accounts.rename' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-field [label]="'common.name' | transloco">
          <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
        </ui-field>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          <button uiButton="link" type="button" (click)="open.set(false)">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class NameDialog {
  private readonly api = inject(Api);
  readonly account = input.required<BankAccount>();
  readonly open = model(false);
  readonly saved = output();
  protected readonly form = new Submit();
  protected readonly name = signal('');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.name.set(this.account().name);
      this.form.reset();
    });
  }

  protected async save() {
    const body = { name: this.name().trim() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${this.account().id}`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}
