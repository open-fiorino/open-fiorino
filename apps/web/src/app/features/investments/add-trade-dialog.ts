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
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Notice, UiInput } from '../../ui';
import { AccountFields } from './account-fields';
import { type Account, type Wrapper } from './model';

interface Outcome {
  saved: boolean;
  rows: { status: 'added' | 'ready' | 'duplicate' | 'error'; message?: string }[];
}

const CURRENCIES = ['PLN', 'USD', 'EUR', 'GBP', 'CHF', 'DKK', 'SEK', 'NOK', 'CZK', 'HUF'];

const PAYERS = [
  { value: 'self', label: 'Pracownik (z pensji)' },
  { value: 'employer', label: 'Pracodawca' },
  { value: 'state', label: 'Państwo (dopłata)' },
];

const TYPES = [
  { value: 'buy', label: 'Zakup' },
  { value: 'sell', label: 'Sprzedaż' },
  { value: 'bond', label: 'Zakup obligacji skarbowych (EDO, COI)' },
  { value: 'dividend', label: 'Dywidenda' },
  { value: 'tax', label: 'Podatek od dywidendy' },
  { value: 'fee', label: 'Prowizja lub opłata' },
  { value: 'deposit', label: 'Wpłata na rachunek' },
  { value: 'withdrawal', label: 'Wypłata z rachunku' },
  { value: 'value', label: 'Wartość całego rachunku (np. PPK)' },
];

@Component({
  selector: 'app-add-trade-dialog',
  imports: [AccountFields, Actions, Button, Dialog, Field, Form, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj transakcję" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field label="Rachunek">
            <select uiInput name="account" [(ngModel)]="accountId">
              @for (a of writable(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }} · {{ a.brokerLabel }} ({{ a.currency }})</option>
              }
              <option [ngValue]="0">Nowy rachunek…</option>
            </select>
          </ui-field>
          @if (accountId() === 0) {
            <ui-field label="Nazwa rachunku"
              ><input uiInput name="name" required maxlength="60" [(ngModel)]="accountName"
            /></ui-field>
            <app-account-fields
              [(broker)]="broker"
              [(brokerName)]="brokerName"
              [(wrapper)]="wrapper"
              [(currency)]="newCurrency"
            />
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
          @if (isBond()) {
            <ui-field label="Seria" hint="Z potwierdzenia zakupu, na przykład EDO0534 albo COI0528">
              <input
                uiInput
                name="symbol"
                required
                maxlength="7"
                autocomplete="off"
                spellcheck="false"
                [(ngModel)]="symbol"
              />
            </ui-field>
            <ui-field label="Liczba obligacji">
              <input
                uiInput
                type="number"
                name="quantity"
                min="1"
                step="1"
                inputmode="numeric"
                required
                [(ngModel)]="quantity"
              />
            </ui-field>
            <ui-field
              label="Cena jednej obligacji"
              suffix="PLN"
              hint="Puste pole: 100 zł; przy zamianie zwykle 99,90 zł"
            >
              <input
                uiInput
                type="number"
                name="price"
                min="0.01"
                step="0.01"
                inputmode="decimal"
                [(ngModel)]="price"
              />
            </ui-field>
          }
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
                min="0.00000001"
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
                min="0.00000001"
                step="any"
                inputmode="decimal"
                required
                [(ngModel)]="price"
              />
            </ui-field>
          }
          @if (needsSymbol()) {
            <ui-field label="Waluta ceny" hint="Puste pole: waluta rynku z symbolu">
              <select uiInput name="currency" [(ngModel)]="priceCurrency">
                <option value="">Waluta rynku</option>
                @for (c of currencies; track c) {
                  <option [value]="c">{{ c }}</option>
                }
              </select>
            </ui-field>
            <ui-field label="Kurs z transakcji" [hint]="rateHint()">
              <input
                uiInput
                type="number"
                name="fxRate"
                min="0.00000001"
                step="any"
                inputmode="decimal"
                [(ngModel)]="fxRate"
              />
            </ui-field>
          }
          @if (isPpkDeposit()) {
            <ui-field label="Kto wpłaca">
              <select uiInput name="payer" [(ngModel)]="payer">
                @for (p of payers; track p.value) {
                  <option [value]="p.value">{{ p.label }}</option>
                }
              </select>
            </ui-field>
          }
          @if (!isBond()) {
            <ui-field
              [label]="type() === 'value' ? 'Wartość rachunku tego dnia' : 'Kwota razem'"
              [suffix]="currency()"
              [hint]="
                isTrade()
                  ? 'Puste pole: sztuki × cena po kursie z pola wyżej, a bez niego po kursie NBP z tego dnia'
                  : ''
              "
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
          }
        </div>
        @if (duplicate()) {
          <ui-notice kind="warning"
            >Taka operacja z tego dnia już jest na rachunku. Jeśli to naprawdę druga taka sama, zapisz ją mimo
            to.</ui-notice
          >
        }
        <ui-actions
          ><button uiButton [busy]="form.busy()">
            {{ duplicate() ? 'Zapisz mimo to' : 'Dodaj' }}
          </button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
})
export class AddTradeDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly accounts = input.required<Account[]>();
  protected readonly writable = computed(() => this.accounts().filter((a) => a.canChange));
  readonly open = model(false);
  readonly saved = output();

  protected readonly types = TYPES;
  protected readonly payers = PAYERS;
  protected readonly payer = signal('self');
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly accountId = signal(0);
  protected readonly accountName = signal('Rachunek maklerski');
  protected readonly broker = signal('other');
  protected readonly brokerName = signal('');
  protected readonly wrapper = signal<Wrapper>('regular');
  protected readonly newCurrency = signal('PLN');
  protected readonly type = signal('buy');
  protected readonly date = signal('');
  protected readonly symbol = signal('');
  protected readonly quantity = signal<number | null>(null);
  protected readonly price = signal<number | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly priceCurrency = signal('');
  protected readonly fxRate = signal<number | null>(null);
  protected readonly currencies = CURRENCIES;
  protected readonly duplicate = signal(false);

  protected readonly isPpkDeposit = computed(
    () =>
      this.type() === 'deposit' &&
      (this.accountId()
        ? this.accounts().find((a) => a.id === this.accountId())?.wrapper === 'ppk'
        : this.wrapper() === 'ppk'),
  );
  protected readonly isTrade = computed(() => this.type() === 'buy' || this.type() === 'sell');
  protected readonly isBond = computed(() => this.type() === 'bond');
  protected readonly needsSymbol = computed(
    () => this.isTrade() || ['dividend', 'tax'].includes(this.type()),
  );
  protected readonly currency = computed(() =>
    this.accountId()
      ? (this.accounts().find((a) => a.id === this.accountId())?.currency ?? 'PLN')
      : this.newCurrency(),
  );

  protected readonly rateHint = computed(() => {
    const unit = `${this.currency()} za 1 ${this.priceCurrency() || 'jednostkę waluty ceny'}`;
    return this.isTrade()
      ? `${unit}. Puste pole: wyliczymy go z kwoty, a bez kwoty weźmiemy średni kurs NBP z dnia transakcji`
      : `${unit}. Puste pole: średni kurs NBP z dnia operacji`;
  });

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
      if (this.open()) this.accountId.set(this.writable()[0]?.id ?? 0);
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
      this.priceCurrency();
      this.fxRate();
      this.accountId();
      this.duplicate.set(false);
    });
  }

  protected async save() {
    let outcome: Outcome['rows'][number] | undefined;
    const ok = await this.form.run(async () => {
      const r = await this.api.post<Outcome>('investments/operations', {
        ...(this.accountId()
          ? { accountId: this.accountId() }
          : {
              newAccount: {
                name: this.accountName(),
                broker: this.broker(),
                brokerName: this.brokerName() || undefined,
                wrapper: this.wrapper(),
                currency: this.newCurrency(),
              },
            }),
        allowDuplicates: this.duplicate(),
        items: [
          {
            type: this.isBond() ? 'buy' : this.type(),
            date: this.date(),
            symbol: this.needsSymbol() || this.isBond() ? this.symbol().trim() : undefined,
            quantity: this.isTrade() || this.isBond() ? (this.quantity() ?? undefined) : undefined,
            price: this.isTrade() || this.isBond() ? (this.price() ?? undefined) : undefined,
            amount: this.isBond() ? undefined : (this.amount() ?? undefined),
            currency: this.isBond() ? undefined : this.priceCurrency() || undefined,
            fxRate: this.isBond() ? undefined : (this.fxRate() ?? undefined),
            payer: this.isPpkDeposit() ? this.payer() : undefined,
          },
        ],
      });
      outcome = r.rows[0];
    });
    if (!ok || !outcome) return;
    if (outcome.status === 'error') this.form.fail(outcome.message ?? '');
    else if (outcome.status === 'duplicate') this.duplicate.set(true);
    else {
      this.open.set(false);
      this.symbol.set('');
      this.quantity.set(null);
      this.price.set(null);
      this.amount.set(null);
      this.fxRate.set(null);
      this.saved.emit();
    }
  }
}
