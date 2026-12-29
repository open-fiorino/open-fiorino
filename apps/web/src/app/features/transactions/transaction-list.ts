import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Failure } from '../../core/failure';
import { get, getPage, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { debounce } from '../../core/debounce';
import { Features } from '../../core/features';
import { today } from '../../core/today';
import { urlState } from '../../core/url-state';
import {
  Amount,
  Button,
  Card,
  DayPipe,
  Empty,
  Field,
  FilterBar,
  longMonth,
  MoneyPipe,
  Pagination,
  Pill,
  day,
  Sort,
  SortHead,
  Table,
  UiInput,
  UiNumber,
  weekday,
} from '../../ui';
import { BulkBar } from './bulk-bar';
import { Destination, destinationText } from './destination';
import { tone } from './look';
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

const EMPTY = { from: '', to: '', account: '', category: '', min: '', max: '', kind: '', tag: '' };
const NO_FILTER = new Set(['', 'none', 'envelope-none']);
type FilterKey = keyof typeof EMPTY;
const FILTER_KEYS = Object.keys(EMPTY) as FilterKey[];

/**
 * Transactions page by page with search, filters and "Wybierz", of every account or of one (`account`). The list of
 * one account with a known balance shows "Saldo po" while it is in the order of days.
 */
@Component({
  selector: 'app-transaction-list',
  imports: [
    Amount,
    BulkBar,
    Button,
    Card,
    DayPipe,
    Destination,
    Empty,
    Failure,
    Field,
    FilterBar,
    FormsModule,
    MoneyPipe,
    Pagination,
    Pill,
    RouterLink,
    SortHead,
    Table,
    TransactionDialog,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transaction-list.html',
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
  `,
})
export class TransactionList {
  /** One account: its own list, without the choice of an account. */
  readonly account = input<number | null>(null);
  readonly accounts = input<BankAccount[]>([]);
  readonly categories = input<Category[]>([]);
  readonly people = input<Personal['people']>([]);
  /** A transaction changed, with what to say about it. */
  readonly changed = output<string>();
  /** "Dodaj gotówkę" on an empty list. */
  readonly add = output();

  protected readonly sort = new Sort('-date');
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  /** Without a budget categories stay out of the list, its filters and its windows. */
  protected readonly budgeting = inject(Features).budgeting;
  protected readonly kinds = KINDS;
  protected readonly size = 50;
  /** Filters and search words, also from links such as spending without an envelope or the app-wide search. */
  private readonly state = urlState({ ...EMPTY, q: '' }, { push: FILTER_KEYS });
  protected readonly query = computed(() => this.state().q.trim());
  protected readonly text = linkedSignal<string, string>({
    source: this.query,
    computation: (q, prev) => (prev && prev.value.trim() === q ? prev.value : q),
  });
  readonly filters = computed(
    () =>
      Object.fromEntries(FILTER_KEYS.map((k) => [k, this.ignored(k) ? '' : this.state()[k]])) as typeof EMPTY,
    { equal: (a, b) => FILTER_KEYS.every((k) => a[k] === b[k]) },
  );
  private ignored(k: FilterKey): boolean {
    return (k === 'account' && !!this.account()) || (k === 'category' && !this.budgeting());
  }
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  /** Opens by itself when filters come from the address, e.g. after the back button. */
  protected readonly advanced = linkedSignal<number, boolean>({
    source: this.active,
    computation: (n, prev) => (prev ? prev.value || (prev.source === 0 && n > 0) : n > 0),
  });
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters(), this.sort.order(), this.account()],
    computation: () => 1,
  });
  protected readonly editing = signal(false);
  protected readonly selected = signal<Transaction | null>(null);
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
      account: this.account() ?? f.account,
      kind: f.kind,
      min: f.min,
      max: f.max,
      category: NO_FILTER.has(f.category) ? '' : f.category,
      uncategorized: f.category === 'none' ? true : '',
      noEnvelope: f.category === 'envelope-none' ? true : '',
      tag: f.tag,
    };
  });
  protected readonly tags = get<string[]>(() => ({ url: 'bank/tags' }));
  readonly totals = get<Totals>(() => ({ url: 'bank/transactions/totals', query: this.params() }));
  protected readonly transactions = getPage<Transaction>(() => ({
    url: 'bank/transactions',
    query: { ...this.params(), page: this.page(), pageSize: this.size, sort: this.sort.order() },
  }));
  protected readonly rows = latest(this.transactions);

  /** A column in zloty only when some amounts are not. */
  protected readonly foreign = computed(
    () => !this.account() && (this.rows()?.items ?? []).some((t) => t.currency !== 'PLN'),
  );
  /** The currency of the one account, for its total. */
  protected readonly currency = computed(
    () => this.accounts().find((a) => a.id === this.account())?.currency ?? 'PLN',
  );
  /** "Saldo po": one account with a known balance, in the order of days. */
  protected readonly after = computed(
    () => !!this.account() && this.byDay() && (this.rows()?.items ?? []).some((t) => t.after !== null),
  );

  /** Nothing saved yet, as opposed to nothing found. */
  readonly blank = computed(() => this.rows()?.total === 0 && !this.active() && !this.query());

  constructor() {
    debounce(this.text, { set: (q) => this.state.update((s) => ({ ...s, q })) });
  }

  protected set(key: FilterKey, value: string | number | null) {
    this.state.update((s) => ({ ...s, [key]: value === null ? '' : String(value) }));
  }
  protected clear() {
    this.state.update((s) => ({ ...s, ...EMPTY }));
  }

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
    () => !this.account() && !this.filters().account && this.accounts().length > 1,
  );
  protected readonly columns = computed(
    () =>
      (this.budgeting() ? 4 : 3) +
      (this.choosing() ? 1 : 0) +
      (this.severalAccounts() ? 1 : 0) +
      (this.foreign() ? 1 : 0) +
      (this.after() ? 1 : 0),
  );
  /** The shop or the sender, else the title; the whole description of the bank is in the panel. */
  protected nameOf = (t: Transaction) => t.counterparty || t.description;
  /** In the list of all accounts a transfer is one row, so its amount has no direction. */
  protected unsigned = (t: Transaction) => t.transfer && !this.params().account;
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

  protected refresh(message = '') {
    this.reload();
    this.changed.emit(message);
  }

  /** Reads the list again after a change outside it. */
  reload() {
    this.tags.reload();
    this.transactions.reload();
    this.totals.reload();
  }
}
