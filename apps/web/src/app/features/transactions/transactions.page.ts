import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get, getPage, type Page } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  Field,
  FilterBar,
  Icon,
  MoneyPipe,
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
import { type BankAccount, type Category, KINDS, type Totals, type Transaction } from './model';
import { TransactionDialog } from './transaction-dialog';

interface Rule {
  id: number;
  pattern: string;
  category: string;
}

const EMPTY = { from: '', to: '', account: '', category: '', min: '', max: '', kind: '' };
type FilterKey = keyof typeof EMPTY;

@Component({
  selector: 'app-transactions-page',
  imports: [
    AddTransactionDialog,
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
    .rules li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    .rules ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class TransactionsPage {
  private readonly api = inject(Api);
  protected readonly errorText = errorText;
  protected readonly kinds = KINDS;
  protected readonly size = 50;
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = signal(EMPTY);
  protected readonly advanced = signal(false);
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
      category: f.category === 'none' ? '' : f.category,
      uncategorized: f.category === 'none' ? true : '',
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
