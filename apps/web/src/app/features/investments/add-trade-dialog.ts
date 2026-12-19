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
import { wrapperLabel } from './model';
import { AccountFields } from './account-fields';
import { type Account, type Wrapper } from './model';
import { debounce } from '../../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Outcome {
  saved: boolean;
  rows: { status: 'added' | 'ready' | 'duplicate' | 'error'; message?: string }[];
}

const CURRENCIES = ['PLN', 'USD', 'EUR', 'GBP', 'CHF', 'DKK', 'SEK', 'NOK', 'CZK', 'HUF'];

const PAYERS = [
  { value: 'self', label: tr('investments.payerSelf') },
  { value: 'employer', label: tr('investments.payerEmployer') },
  { value: 'state', label: tr('investments.payerState') },
];

const TYPES = [
  { value: 'buy', label: tr('investments.buy') },
  { value: 'sell', label: tr('investments.sell') },
  { value: 'bond', label: tr('investments.bondBuy') },
  { value: 'dividend', label: tr('investments.dividend') },
  { value: 'tax', label: tr('investments.dividendTax') },
  { value: 'fee', label: tr('investments.fee') },
  { value: 'deposit', label: tr('investments.deposit') },
  { value: 'withdrawal', label: tr('investments.withdrawal') },
  { value: 'value', label: tr('investments.accountValue') },
];

@Component({
  selector: 'app-add-trade-dialog',
  imports: [TranslocoPipe, AccountFields, Actions, Button, Dialog, Field, Form, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.addTransaction' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field [label]="'investments.account' | transloco">
            <select uiInput name="account" [(ngModel)]="accountId">
              @for (a of writable(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }} · {{ a.brokerLabel }} ({{ a.currency }})</option>
              }
              <option [ngValue]="0">{{ 'investments.newAccount' | transloco }}</option>
            </select>
          </ui-field>
          @if (accountId() === 0) {
            <ui-field [label]="'investments.accountName' | transloco"
              ><input uiInput name="name" required maxlength="60" [(ngModel)]="accountName"
            /></ui-field>
            <app-account-fields
              [(broker)]="broker"
              [(brokerName)]="brokerName"
              [(wrapper)]="wrapper"
              [(currency)]="newCurrency"
            />
          }
          <ui-field [label]="'common.kind' | transloco">
            <select uiInput name="type" [(ngModel)]="type">
              @for (t of types; track t.value) {
                <option [value]="t.value">{{ t.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'common.date' | transloco"
            ><input uiInput type="date" name="date" required [max]="today" [(ngModel)]="date"
          /></ui-field>
          @if (isBond()) {
            <ui-field
              [label]="'investments.series' | transloco"
              [hint]="'investments.seriesHint' | transloco"
            >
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
            <ui-field [label]="'investments.bondCount' | transloco">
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
              [label]="'investments.bondPrice' | transloco"
              [suffix]="'investments.currencyCode' | transloco"
              [hint]="'investments.bondPriceHint' | transloco"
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
            <ui-field [label]="'investments.shareSymbol' | transloco" [hint]="found()">
              <input uiInput name="symbol" list="symbols" autocomplete="off" required [(ngModel)]="symbol" />
              <datalist id="symbols">
                @for (f of search.value() ?? []; track f.symbol) {
                  <option [value]="f.symbol">{{ f.name }}, {{ f.exchange }}</option>
                }
              </datalist>
            </ui-field>
          }
          @if (isTrade()) {
            <ui-field [label]="'investments.quantity' | transloco">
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
            <ui-field
              [label]="'investments.unitPrice' | transloco"
              [hint]="'investments.quoteCurrencyHint' | transloco"
            >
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
            <ui-field
              [label]="'investments.priceCurrency' | transloco"
              [hint]="'investments.marketCurrencyHint' | transloco"
            >
              <select uiInput name="currency" [(ngModel)]="priceCurrency">
                <option value="">{{ 'investments.marketCurrency' | transloco }}</option>
                @for (c of currencies; track c) {
                  <option [value]="c">{{ c }}</option>
                }
              </select>
            </ui-field>
            <ui-field [label]="'investments.tradeRate' | transloco" [hint]="rateHint()">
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
            <ui-field [label]="'investments.payer' | transloco">
              <select uiInput name="payer" [(ngModel)]="payer">
                @for (p of payers; track p.value) {
                  <option [value]="p.value">{{ p.label }}</option>
                }
              </select>
            </ui-field>
          }
          @if (!isBond()) {
            <ui-field
              [label]="
                type() === 'value'
                  ? ('investments.accountValueOn' | transloco)
                  : ('investments.totalAmount' | transloco)
              "
              [suffix]="currency()"
              [hint]="isTrade() ? ('investments.totalAmountHint' | transloco) : ''"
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
          <ui-notice kind="warning">{{ 'investments.duplicateWarning' | transloco }}</ui-notice>
        }
        <ui-actions
          ><button uiButton [busy]="form.busy()">
            {{ duplicate() ? ('investments.saveAnyway' | transloco) : ('investments.add' | transloco) }}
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
  /** Opens with a new account of this kind and its first deposit. */
  readonly preset = input<Wrapper | null>(null);
  readonly saved = output();

  protected readonly types = TYPES;
  protected readonly payers = PAYERS;
  protected readonly payer = signal('self');
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly accountId = signal(0);
  protected readonly accountName = signal(tr('investments.brokerAccount'));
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
    const unit = tr('investments.rateFor', {
      currency: this.currency(),
      priceCurrency: this.priceCurrency() || tr('investments.priceCurrencyUnit'),
    });
    return this.isTrade() ? tr('investments.rateHintTrade', { unit }) : tr('investments.rateHint', { unit });
  });

  private readonly query = signal('');
  protected readonly search = get<{ symbol: string; name: string; exchange: string }[]>(() =>
    this.query().length > 1 ? { url: 'investments/search', query: { q: this.query() } } : undefined,
  );
  protected readonly found = computed(() => {
    const hit = this.search.hasValue()
      ? this.search.value().find((f) => f.symbol === this.symbol().trim().toUpperCase())
      : undefined;
    return hit ? hit.name : tr('investments.symbolSearchHint');
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const kind = this.preset();
      this.accountId.set(kind ? 0 : (this.writable()[0]?.id ?? 0));
      if (!kind) return;
      this.wrapper.set(kind);
      this.accountName.set(wrapperLabel(kind));
      this.type.set('deposit');
    });
    debounce(this.symbol, this.query, 300);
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
