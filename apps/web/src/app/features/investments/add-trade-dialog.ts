import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Button, Dialog, Field, Notice, UiInput } from '../../ui';
import { type Account, WRAPPERS, type Wrapper } from './model';

interface Outcome {
  saved: boolean;
  rows: { status: 'added' | 'ready' | 'duplicate' | 'error'; message?: string }[];
}

const TYPES = [
  { value: 'buy', label: 'Zakup' },
  { value: 'sell', label: 'Sprzedaż' },
  { value: 'dividend', label: 'Dywidenda' },
  { value: 'tax', label: 'Podatek od dywidendy' },
  { value: 'fee', label: 'Prowizja lub opłata' },
  { value: 'deposit', label: 'Wpłata na rachunek' },
  { value: 'withdrawal', label: 'Wypłata z rachunku' },
];

@Component({
  selector: 'app-add-trade-dialog',
  imports: [FormsModule, Dialog, Field, UiInput, Button, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj transakcję" [(open)]="open">
      <form class="stack" (ngSubmit)="save()">
        <div class="form-grid">
          <ui-field label="Rachunek">
            <select uiInput name="account" [(ngModel)]="accountId">
              @for (a of accounts(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }} ({{ a.currency }})</option>
              }
              <option [ngValue]="0">Nowy rachunek…</option>
            </select>
          </ui-field>
          @if (accountId() === 0) {
            <ui-field label="Nazwa rachunku"
              ><input uiInput name="accountName" [(ngModel)]="accountName"
            /></ui-field>
            <ui-field label="Rodzaj rachunku">
              <select uiInput name="wrapper" [(ngModel)]="wrapper">
                @for (w of wrappers; track w.value) {
                  <option [value]="w.value">{{ w.label }}</option>
                }
              </select>
            </ui-field>
          }
          <ui-field label="Rodzaj">
            <select uiInput name="type" [(ngModel)]="type">
              @for (t of types; track t.value) {
                <option [value]="t.value">{{ t.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Data"
            ><input uiInput type="date" name="date" required [max]="today" [(ngModel)]="date"
          /></ui-field>
          @if (needsSymbol()) {
            <ui-field label="Symbol waloru" [hint]="found()">
              <input uiInput name="symbol" list="symbols" autocomplete="off" required [(ngModel)]="symbol" />
              <datalist id="symbols">
                @for (f of search.value() ?? []; track f.symbol) {
                  <option [value]="f.symbol">{{ f.name }}, {{ f.exchange }}</option>
                }
              </datalist>
            </ui-field>
          }
          @if (isTrade()) {
            <ui-field label="Liczba sztuk">
              <input
                uiInput
                type="number"
                name="quantity"
                min="0"
                step="any"
                inputmode="decimal"
                required
                [(ngModel)]="quantity"
              />
            </ui-field>
            <ui-field label="Cena jednej sztuki" hint="W walucie notowań">
              <input
                uiInput
                type="number"
                name="price"
                min="0"
                step="any"
                inputmode="decimal"
                required
                [(ngModel)]="price"
              />
            </ui-field>
          }
          <ui-field
            label="Kwota razem"
            [suffix]="currency()"
            [hint]="isTrade() ? 'Puste pole: policzymy po kursie NBP z tego dnia' : ''"
          >
            <input
              uiInput
              type="number"
              name="amount"
              min="0"
              step="0.01"
              inputmode="decimal"
              [required]="!isTrade()"
              [(ngModel)]="amount"
            />
          </ui-field>
        </div>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        @if (duplicate()) {
          <ui-notice kind="warning"
            >Taka operacja z tego dnia już jest na rachunku. Jeśli to naprawdę druga taka sama, zapisz ją mimo
            to.</ui-notice
          >
        }
        <button uiButton [disabled]="busy()">{{ duplicate() ? 'Zapisz mimo to' : 'Dodaj' }}</button>
      </form>
    </ui-dialog>
  `,
})
export class AddTradeDialog {
  private readonly api = inject(Api);
  readonly accounts = input.required<Account[]>();
  readonly open = model(false);
  readonly saved = output();

  protected readonly types = TYPES;
  protected readonly wrappers = WRAPPERS;
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly accountId = signal(0);
  protected readonly accountName = signal('XTB');
  protected readonly wrapper = signal<Wrapper>('regular');
  protected readonly type = signal('buy');
  protected readonly date = signal('');
  protected readonly symbol = signal('');
  protected readonly quantity = signal<number | null>(null);
  protected readonly price = signal<number | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly duplicate = signal(false);
  protected readonly busy = signal(false);

  protected readonly isTrade = computed(() => this.type() === 'buy' || this.type() === 'sell');
  protected readonly needsSymbol = computed(
    () => this.isTrade() || ['dividend', 'tax'].includes(this.type()),
  );
  protected readonly currency = computed(
    () => this.accounts().find((a) => a.id === this.accountId())?.currency ?? 'PLN',
  );

  private readonly query = signal('');
  protected readonly search = get<{ symbol: string; name: string; exchange: string }[]>(() =>
    this.query().length > 1 ? { url: 'investments/search', query: { q: this.query() } } : undefined,
  );
  protected readonly found = computed(() => {
    const hit = this.search.hasValue()
      ? this.search.value().find((f) => f.symbol === this.symbol().trim().toUpperCase())
      : undefined;
    return hit ? hit.name : 'Wpisz nazwę spółki albo symbol, na przykład CDR.PL';
  });

  constructor() {
    effect(() => {
      if (this.open()) this.accountId.set(this.accounts()[0]?.id ?? 0);
    });
    effect((done) => {
      const text = this.symbol().trim();
      const timer = setTimeout(() => this.query.set(text), 300);
      done(() => clearTimeout(timer));
    });
    effect(() => {
      this.type();
      this.date();
      this.symbol();
      this.quantity();
      this.price();
      this.amount();
      this.accountId();
      this.duplicate.set(false);
    });
  }

  protected async save() {
    this.busy.set(true);
    this.error.set('');
    try {
      if (this.accountId() === 0) {
        const created = await this.api.post<{ id: number }>('investments/accounts', {
          name: this.accountName(),
          wrapper: this.wrapper(),
        });
        this.saved.emit();
        this.accountId.set(created.id);
      }
      const r = await this.api.post<Outcome>('investments/operations', {
        accountId: this.accountId(),
        allowDuplicates: this.duplicate(),
        items: [
          {
            type: this.type(),
            date: this.date(),
            symbol: this.needsSymbol() ? this.symbol().trim() : undefined,
            quantity: this.isTrade() ? (this.quantity() ?? undefined) : undefined,
            price: this.isTrade() ? (this.price() ?? undefined) : undefined,
            amount: this.amount() ?? undefined,
          },
        ],
      });
      const row = r.rows[0];
      if (row.status === 'error') this.error.set(row.message ?? '');
      else if (row.status === 'duplicate') this.duplicate.set(true);
      else {
        this.open.set(false);
        this.symbol.set('');
        this.quantity.set(null);
        this.price.set(null);
        this.amount.set(null);
        this.saved.emit();
      }
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
