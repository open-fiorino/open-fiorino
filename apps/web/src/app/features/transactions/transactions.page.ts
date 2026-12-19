import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get, getPage, type Page } from '../../core/api';
import {
  Amount,
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  Field,
  FilterBar,
  Icon,
  MoneyPipe,
  noRateText,
  Notice,
  PageHeader,
  Pagination,
  Pill,
  plural,
  Stat,
  Table,
  UiInput,
} from '../../ui';
import { AddTransactionDialog } from './add-transaction-dialog';
import { BankAccounts } from './bank-accounts';
import { type BankAccount, type Category, KINDS, type Rule, type Totals, type Transaction } from './model';
import { RulesList } from './rules-list';
import { TransactionDialog } from './transaction-dialog';

const EMPTY = { from: '', to: '', account: '', category: '', min: '', max: '', kind: '' };
const NO_FILTER = new Set(['', 'none', 'envelope-none']);
type FilterKey = keyof typeof EMPTY;

@Component({
  selector: 'app-transactions-page',
  imports: [
    AddTransactionDialog,
    Amount,
    BankAccounts,
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    Field,
    FilterBar,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    PageHeader,
    Pagination,
    Pill,
    RouterLink,
    RulesList,
    Stat,
    Table,
    TransactionDialog,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transactions.page.html',
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 16px;
    }
    .cat {
      max-width: 100%;
      text-align: left;
    }
    td .row {
      flex-wrap: nowrap;
      justify-content: flex-end;
    }
  `,
})
export class TransactionsPage {
  private readonly api = inject(Api);
  /** Filters from a link, e.g. spending without an envelope: `?from=…&to=…&kind=expense&envelope=none`. */
  readonly from = input<string>();
  readonly to = input<string>();
  readonly kind = input<string>();
  readonly envelope = input<string>();
  readonly category = input<string>();
  protected readonly errorText = errorText;
  protected readonly kinds = KINDS;
  protected readonly size = 50;
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = linkedSignal(() => ({
    ...EMPTY,
    from: this.from() ?? '',
    to: this.to() ?? '',
    kind: this.kind() ?? '',
    category: this.category() === 'none' ? 'none' : this.envelope() === 'none' ? 'envelope-none' : '',
  }));
  protected readonly advanced = linkedSignal(
    () => !!(this.from() || this.to() || this.kind() || this.envelope() || this.category()),
  );
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters()],
    computation: () => 1,
  });
  protected readonly message = signal('');
  protected readonly adding = signal(false);
  protected readonly editing = signal(false);
  protected readonly selected = signal<Transaction | null>(null);

  private readonly params = computed(() => {
    const f = this.filters();
    return {
      q: this.query(),
      from: f.from,
      to: f.to,
      account: f.account,
      kind: f.kind,
      min: f.min,
      max: f.max,
      category: NO_FILTER.has(f.category) ? '' : f.category,
      uncategorized: f.category === 'none' ? true : '',
      noEnvelope: f.category === 'envelope-none' ? true : '',
    };
  });
  protected readonly accounts = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly categories = get<Category[]>(() => ({ url: 'bank/categories' }));
  protected readonly rules = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly totals = get<Totals>(() => ({ url: 'bank/transactions/totals', query: this.params() }));
  protected readonly transactions = getPage<Transaction>(() => ({
    url: 'bank/transactions',
    query: { ...this.params(), page: this.page(), pageSize: this.size },
  }));
  protected readonly rows = linkedSignal<Page<Transaction> | undefined, Page<Transaction> | undefined>({
    source: () => (this.transactions.hasValue() ? this.transactions.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });

  /** Nothing saved yet, as opposed to nothing found. */
  protected readonly blank = computed(() => this.rows()?.total === 0 && !this.active() && !this.query());

  constructor() {
    effect((done) => {
      const text = this.text().trim();
      const timer = setTimeout(() => this.query.set(text), 250);
      done(() => clearTimeout(timer));
    });
  }

  protected set(key: FilterKey, value: string | number | null) {
    this.filters.update((f) => ({ ...f, [key]: value === null ? '' : String(value) }));
  }
  protected clear() {
    this.filters.set(EMPTY);
  }

  protected readonly noRateText = noRateText;
  protected countLabel = (n: number) => plural(n, 'transakcja', 'transakcje', 'transakcji');

  protected open(t: Transaction) {
    this.selected.set(t);
    this.editing.set(true);
  }

  protected refresh(message = '') {
    this.message.set(message);
    this.transactions.reload();
    this.totals.reload();
    this.accounts.reload();
    this.rules.reload();
  }

  protected async removeRule(id: number) {
    try {
      await this.api.delete(`bank/rules/${id}`);
      this.refresh('Reguła usunięta.');
    } catch (e) {
      this.message.set(errorText(e));
    }
  }
}
