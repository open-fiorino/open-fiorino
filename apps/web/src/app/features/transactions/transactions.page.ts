import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get, getPage, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import {
  Sort,
  Amount,
  Button,
  Card,
  DayPipe,
  Details,
  duplicatesText,
  weekday,
  Empty,
  Field,
  FilterBar,
  longMonth,
  MoneyPipe,
  noRateText,
  Notice,
  Pagination,
  Pill,
  day,
  Stat,
  SortHead,
  Table,
  UiInput,
  UiNumber,
  Stats,
} from '../../ui';
import { TRANSACTION_VIEWS } from '../../shell/nav';
import { today } from '../../core/today';
import { AddTransactionDialog } from './add-transaction-dialog';
import { AssignPanel } from './assign-panel';
import { BulkBar } from './bulk-bar';
import {
  type BankAccount,
  type Category,
  hiddenLabel,
  KINDS,
  type Personal,
  type Totals,
  type Transaction,
} from './model';
import { TransactionDialog } from './transaction-dialog';
import { Destination, destinationText } from './destination';
import { tone } from './look';
import { debounce } from '../../core/debounce';
import { urlState } from '../../core/url-state';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

const EMPTY = { from: '', to: '', account: '', category: '', min: '', max: '', kind: '', tag: '' };
const NO_FILTER = new Set(['', 'none', 'envelope-none']);
type FilterKey = keyof typeof EMPTY;
const FILTER_KEYS = Object.keys(EMPTY) as FilterKey[];

@Component({
  selector: 'app-transactions-page',
  imports: [
    Failure,
    Header,
    HeaderAction,
    SortHead,
    TranslocoPipe,
    Stats,
    AddTransactionDialog,
    Amount,
    AssignPanel,
    BulkBar,
    Button,
    Card,
    DayPipe,
    Destination,
    Details,
    Empty,
    Field,
    FilterBar,
    FormsModule,
    MoneyPipe,
    Notice,
    Pagination,
    Pill,
    RouterLink,
    Stat,
    Table,
    TransactionDialog,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transactions.page.html',
  styles: `
    .choose {
      align-self: flex-end;
      margin-block: -8px;
    }
    .cat {
      position: relative;
      z-index: 1;
      display: inline-flex;
      max-width: 100%;
      min-height: 32px;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }
    .cat:hover {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    /* The name of an account takes one line where a computer has room for it. */
    @container (min-width: 1000px) {
      td.account {
        white-space: nowrap;
      }
    }
    .dest .row {
      flex-wrap: nowrap;
    }
    .to {
      margin-block: 4px 2px;
      color: var(--text);
    }
    /* Long names of the people it is hidden from break into lines instead of widening the table. */
    ui-pill.names {
      max-width: 220px;
      text-align: left;
      white-space: normal;
      overflow-wrap: anywhere;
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
      font-weight: 500;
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
  protected readonly sort = new Sort('-date');
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  protected readonly views = TRANSACTION_VIEWS;
  protected readonly kinds = KINDS;
  protected readonly size = 50;
  /** Filters and search words, also from links such as spending without an envelope or the app-wide search. */
  private readonly state = urlState({ ...EMPTY, q: '' }, { push: FILTER_KEYS });
  protected readonly query = computed(() => this.state().q.trim());
  protected readonly text = linkedSignal<string, string>({
    source: this.query,
    computation: (q, prev) => (prev && prev.value.trim() === q ? prev.value : q),
  });
  protected readonly filters = computed(
    () => Object.fromEntries(FILTER_KEYS.map((k) => [k, this.state()[k]])) as typeof EMPTY,
    { equal: (a, b) => FILTER_KEYS.every((k) => a[k] === b[k]) },
  );
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  /** Opens by itself when filters come from the address, e.g. after the back button. */
  protected readonly advanced = linkedSignal<number, boolean>({
    source: this.active,
    computation: (n, prev) => (prev ? prev.value || (prev.source === 0 && n > 0) : n > 0),
  });
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters(), this.sort.order()],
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
  protected readonly tags = get<string[]>(() => ({ url: 'bank/tags' }));
  protected readonly personal = get<Personal>(() => ({
    url: 'bank/personal',
    query: { month: (this.filters().from || today()).slice(0, 7) },
  }));
  protected readonly totals = get<Totals>(() => ({ url: 'bank/transactions/totals', query: this.params() }));
  protected readonly transactions = getPage<Transaction>(() => ({
    url: 'bank/transactions',
    query: { ...this.params(), page: this.page(), pageSize: this.size, sort: this.sort.order() },
  }));
  protected readonly rows = latest(this.transactions);

  /** A column in zloty only when some amounts are not. */
  protected readonly foreign = computed(() => (this.rows()?.items ?? []).some((t) => t.currency !== 'PLN'));

  /** Nothing saved yet, as opposed to nothing found. */
  protected readonly blank = computed(() => this.rows()?.total === 0 && !this.active() && !this.query());

  constructor() {
    debounce(this.text, { set: (q) => this.state.update((s) => ({ ...s, q })) });
  }

  protected set(key: FilterKey, value: string | number | null) {
    this.state.update((s) => ({ ...s, [key]: value === null ? '' : String(value) }));
  }
  protected clear() {
    this.state.update((s) => ({ ...s, ...EMPTY }));
  }

  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
  protected readonly longMonth = longMonth;
  protected hiddenLabel = (p: NonNullable<Transaction['privacy']>) => hiddenLabel(p, day);

  protected open(t: Transaction) {
    if (t.personal) return;
    this.selected.set(t);
    this.editing.set(true);
  }

  /** Days head the list while it is in the order of days; another order has none. */
  protected readonly byDay = computed(() => /^-?date$/.test(this.sort.order()));
  /** The account says something only when there is more than one. */
  protected readonly severalAccounts = computed(
    () => !this.filters().account && (this.accounts.value()?.length ?? 0) > 1,
  );
  protected readonly columns = computed(
    () => 4 + (this.choosing() ? 1 : 0) + (this.severalAccounts() ? 1 : 0) + (this.foreign() ? 1 : 0),
  );
  /** The shop or the sender, else the title; the whole description of the bank is in the panel. */
  protected nameOf = (t: Transaction) => t.counterparty || t.description;
  /** In the list of all accounts a transfer is one row, so its amount has no direction. */
  protected unsigned = (t: Transaction) => t.transfer && !this.filters().account;
  protected toneOf = (t: Transaction) => tone(t.amount, t.transfer);
  protected abs = Math.abs;
  /** `piątek, 25 grudnia`, with the year when it is another one. */
  protected dayOf = (d: string) =>
    d.slice(0, 4) === today().slice(0, 4) ? weekday(d) : `${weekday(d)} ${d.slice(0, 4)}`;
  /** What a phone shows under the name, where the columns are gone. */
  protected under(t: Transaction): string {
    return [
      this.byDay() ? '' : t.personal ? longMonth(t.date) : day(t.date),
      this.severalAccounts() ? t.account : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** Choosing many is rare, so the boxes show on demand. */
  protected readonly choosing = signal(false);
  protected choose() {
    this.choosing.update((on) => !on);
    this.checked.set([]);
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

  protected categoryText = destinationText;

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
    this.personal.reload();
  }
}
