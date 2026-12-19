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
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, type Option, Segmented, UiInput } from '../../ui';
import { today } from '../../core/today';
import { type BankAccount, type Category } from './model';

const SIDES: Option<'expense' | 'income'>[] = [
  { value: 'expense', label: 'Wydatek' },
  { value: 'income', label: 'Wpływ' },
];

/** A transaction typed in by hand, cash by default. */
@Component({
  selector: 'app-add-transaction-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj transakcję" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented label="Rodzaj" [options]="sides" [(value)]="side" />
        <div class="form-grid">
          <ui-field label="Kwota" suffix="zł">
            <input
              uiInput
              name="amount"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-field label="Data"
            ><input uiInput name="date" type="date" required [(ngModel)]="date"
          /></ui-field>
        </div>
        <ui-field label="Opis"
          ><input uiInput name="description" required [(ngModel)]="description"
        /></ui-field>
        <div class="form-grid">
          <ui-field label="Kategoria">
            <select uiInput name="categoryId" [(ngModel)]="categoryId">
              <option [ngValue]="null">Rozpoznaj z opisu</option>
              @for (c of categories(); track c.id) {
                <option [ngValue]="c.id">{{ c.name }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Konto">
            <select uiInput name="accountId" [(ngModel)]="accountId">
              @if (!hasCash()) {
                <option [ngValue]="null">Gotówka</option>
              }
              @for (a of accounts(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }}</option>
              }
            </select>
          </ui-field>
        </div>
        <ui-actions><button uiButton [busy]="form.busy()">Dodaj transakcję</button></ui-actions>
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
      categoryId: this.categoryId(),
    };
    if (!(await this.form.run(() => this.api.post('bank/transactions', body)))) return;
    this.open.set(false);
    this.saved.emit('Transakcja dodana.');
  }
}
