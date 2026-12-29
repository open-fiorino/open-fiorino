import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Features } from '../../core/features';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, type Option, Segmented, UiInput, UiNumber } from '../../ui';
import { today } from '../../core/today';
import { type BankAccount, type Category } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const SIDES: Option<'expense' | 'income'>[] = [
  { value: 'expense', label: tr('transactions.expense') },
  { value: 'income', label: tr('transactions.incomeOne') },
];

/** A transaction typed in by hand, cash by default. */
@Component({
  selector: 'app-add-transaction-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'transactions.add' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented [label]="'common.kind' | transloco" [options]="sides" [(value)]="side" />
        <div class="form-grid">
          <ui-field [label]="'common.amount' | transloco" [suffix]="'common.currency' | transloco">
            <input
              uiInput
              name="amount"
              uiNumber
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-field [label]="'common.date' | transloco"
            ><input uiInput name="date" type="date" required [(ngModel)]="date"
          /></ui-field>
        </div>
        <ui-field [label]="'common.description' | transloco"
          ><input uiInput name="description" required [(ngModel)]="description"
        /></ui-field>
        <div class="form-grid">
          @if (budgeting()) {
            <ui-field [label]="'common.category' | transloco">
              <select uiInput name="categoryId" [(ngModel)]="categoryId">
                <option [ngValue]="null">{{ 'transactions.detectCategory' | transloco }}</option>
                @for (c of categories(); track c.id) {
                  <option [ngValue]="c.id">{{ c.name }}</option>
                }
              </select>
            </ui-field>
          }
          <ui-field [label]="'common.account' | transloco">
            <select uiInput name="accountId" [(ngModel)]="accountId">
              @if (!hasCash()) {
                <option [ngValue]="null">{{ 'transactions.cash' | transloco }}</option>
              }
              @for (a of accounts(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }}</option>
              }
            </select>
          </ui-field>
        </div>
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'transactions.add' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
})
export class AddTransactionDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly accounts = input<BankAccount[]>([]);
  readonly categories = input<Category[]>([]);
  readonly saved = output<string>();
  /** Without a budget the category is found from the description, as for a statement. */
  protected readonly budgeting = inject(Features).budgeting;

  protected readonly sides = SIDES;
  protected readonly side = signal<'expense' | 'income'>('expense');
  protected readonly amount = signal<number | null>(null);
  protected readonly date = signal(today());
  protected readonly description = signal('');
  protected readonly categoryId = signal<number | null>(null);
  protected readonly accountId = signal<number | null>(null);
  protected readonly hasCash = () => this.accounts().some((a) => a.cash);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.amount.set(null);
      this.description.set('');
      this.form.reset();
      this.date.set(today());
      this.accountId.set(untracked(() => this.accounts().find((a) => a.cash)?.id ?? null));
    });
  }

  protected async save() {
    const amount = Number(this.amount());
    const body = {
      accountId: this.accountId() ?? undefined,
      date: this.date(),
      amount: this.side() === 'expense' ? -amount : amount,
      description: this.description(),
      categoryId: this.budgeting() ? this.categoryId() : null,
    };
    if (!(await this.form.run(() => this.api.post('bank/transactions', body)))) return;
    this.open.set(false);
    this.saved.emit(tr('transactions.added'));
  }
}
