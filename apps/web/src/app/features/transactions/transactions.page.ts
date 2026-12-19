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
import { Auth } from '../../core/auth';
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
  longMonth,
  MoneyPipe,
  duplicatesText,
  noRateText,
  Notice,
  PageHeader,
  Pagination,
  Pill,
  plural,
  shortDay,
  Stat,
  Table,
  UiInput,
} from '../../ui';
import { AddTransactionDialog } from './add-transaction-dialog';
import { AssignPanel } from './assign-panel';
import { BankAccounts } from './bank-accounts';
import { BulkBar } from './bulk-bar';
import {
  type BankAccount,
  type Category,
  hiddenLabel,
  KINDS,
  type Personal,
  type Rule,
  today,
  type Totals,
  type Transaction,
} from './model';
import { RulesList } from './rules-list';
import { TransactionDialog } from './transaction-dialog';

const EMPTY = { from: '', to: '', account: '', category: '', min: '', max: '', kind: '', tag: '' };
const NO_FILTER = new Set(['', 'none', 'envelope-none']);
type FilterKey = keyof typeof EMPTY;

@Component({
  selector: 'app-transactions-page',
  imports: [
    AddTransactionDialog,
    Amount,
    AssignPanel,
    BankAccounts,
    BulkBar,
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
    .marks {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 6px;
      margin-top: 4px;
    }
    .open {
      max-width: 100%;
      font: inherit;
      font-weight: 600;
      text-align: left;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .people {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .people li {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding-block: 8px;
    }
  `,
})
export class TransactionsPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  /** Filters from a link, e.g. spending without an envelope: `?from=…&to=…&kind=expense&envelope=none`. */
  readonly from = input<string>();
  readonly to = input<string>();
  readonly kind = input<string>();
  readonly envelope = input<string>();
  readonly category = input<string>();
  /** Search words from a link, e.g. from the app-wide search. */
  readonly q = input<string>();
  protected readonly errorText = errorText;
  protected readonly kinds = KINDS;
  protected readonly size = 50;
  protected readonly text = linkedSignal(() => this.q() ?? '');
  protected readonly query = linkedSignal(() => this.q()?.trim() ?? '');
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
  /** Raised for the "Przypisz" panel when transactions changed outside it. */
  protected readonly version = signal(0);
  protected readonly checked = linkedSignal<unknown, number[]>({
    source: () => [this.query(), this.filters(), this.page()],
    computation: () => [],
  });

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
      tag: f.tag,
    };
  });
  protected readonly accounts = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly writableAccounts = computed(() =>
    (this.accounts.value() ?? []).filter((a) => a.canChange),
  );
  protected readonly categories = get<Category[]>(() => ({ url: 'bank/categories' }));
  protected readonly rules = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly tags = get<string[]>(() => ({ url: 'bank/tags' }));
  protected readonly personal = get<Personal>(() => ({
    url: 'bank/personal',
    query: { month: (this.filters().from || today()).slice(0, 7) },
  }));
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
  protected readonly duplicatesText = duplicatesText;
  protected readonly longMonth = longMonth;
  protected hiddenLabel = (p: NonNullable<Transaction['privacy']>) => hiddenLabel(p, shortDay);
  protected countLabel = (n: number) => plural(n, 'transakcja', 'transakcje', 'transakcji');

  protected open(t: Transaction) {
    if (t.personal) return;
    this.selected.set(t);
    this.editing.set(true);
  }

  protected isChecked = (id: number) => this.checked().includes(id);
  protected readonly changeable = computed(() => (this.rows()?.items ?? []).filter((t) => t.canChange));
  protected allChecked = computed(() => {
    const items = this.changeable();
    return items.length > 0 && items.every((t) => this.checked().includes(t.id));
  });

  protected check(id: number, on: boolean) {
    this.checked.update((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  }

  protected checkAll(on: boolean) {
    this.checked.set(on ? this.changeable().map((t) => t.id) : []);
  }

  protected categoryText(t: Transaction) {
    if (t.splits.length) return `Podział: ${t.splits.map((s) => s.category).join(', ')}`;
    return t.category ?? 'Bez kategorii';
  }

  protected afterBulk(message: string) {
    this.checked.set([]);
    this.refresh(message);
  }

  protected refresh(message = '', fromPanel = false) {
    if (!fromPanel) this.version.update((v) => v + 1);
    this.tags.reload();
    this.message.set(message);
    this.transactions.reload();
    this.totals.reload();
    this.accounts.reload();
    this.rules.reload();
    this.personal.reload();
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
