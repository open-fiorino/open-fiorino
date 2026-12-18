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
import { Api, errorText } from '../../core/api';
import { Button, Dialog, Field, Notice, type Option, Segmented, UiInput } from '../../ui';
import { type BankAccount, type Category, today } from './model';

const SIDES: Option<'expense' | 'income'>[] = [
  { value: 'expense', label: 'Wydatek' },
  { value: 'income', label: 'Wpływ' },
];

/** A transaction typed in by hand, cash by default. */
@Component({
  selector: 'app-add-transaction-dialog',
  imports: [Button, Dialog, Field, FormsModule, Notice, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj transakcję" [(open)]="open">
      <form class="stack" (ngSubmit)="save()">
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
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-field label="Data"><input uiInput name="date" type="date" [(ngModel)]="date" /></ui-field>
        </div>
        <ui-field label="Opis"><input uiInput name="description" [(ngModel)]="description" /></ui-field>
        <div class="form-grid">
          <ui-field label="Kategoria">
            <select uiInput name="category" [(ngModel)]="categoryId">
              <option [ngValue]="null">Rozpoznaj z opisu</option>
              @for (c of categories(); track c.id) {
                <option [ngValue]="c.id">{{ c.name }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Konto">
            <select uiInput name="account" [(ngModel)]="accountId">
              @if (!hasCash()) {
                <option [ngValue]="null">Gotówka</option>
              }
              @for (a of accounts(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }}</option>
              }
            </select>
          </ui-field>
        </div>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <div class="row">
          <button uiButton type="submit" [busy]="busy()">Dodaj</button>
        </div>
      </form>
    </ui-dialog>
  `,
})
export class AddTransactionDialog {
  private readonly api = inject(Api);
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
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly hasCash = () => this.accounts().some((a) => a.cash);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.amount.set(null);
      this.description.set('');
      this.error.set('');
      this.date.set(today());
      this.accountId.set(untracked(() => this.accounts().find((a) => a.cash)?.id ?? null));
    });
  }

  protected async save() {
    const amount = Number(this.amount());
    if (!amount || amount <= 0) {
      this.error.set('Wpisz kwotę większą od zera.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('bank/transactions', {
        accountId: this.accountId() ?? undefined,
        date: this.date(),
        amount: this.side() === 'expense' ? -amount : amount,
        description: this.description(),
        categoryId: this.categoryId(),
      });
      this.open.set(false);
      this.saved.emit('Transakcja dodana.');
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}
