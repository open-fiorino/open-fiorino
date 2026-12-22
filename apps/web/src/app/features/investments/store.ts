import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type Params, Router } from '@angular/router';
import { get, latest } from '../../core/api';
import { type Holding, type Money, MONEY, type Portfolio, type Wrapper, WRAPPERS } from './model';

/** A transaction another screen suggests; the person checks it before it is saved. */
export interface TradeDraft {
  type: 'dividend';
  accountId: number;
  symbol: string;
  date: string;
  amount: number | null;
  exDate: string;
  /** What to check before saving. */
  hint: string;
}

const KEY = 'openfiorino.investments.currency';

/** The currency picked on this device; without storage zloty. */
function remembered(): Money {
  try {
    const saved = localStorage.getItem(KEY);
    return MONEY.find((m) => m.value === saved)?.value ?? 'PLN';
  } catch {
    return 'PLN';
  }
}

/**
 * What every screen of the section shares: the accounts picked, their portfolio, the operation open in the
 * side panel and the dialogs. The picks live in the address, so a link shows the same picture.
 */
@Injectable()
export class InvestmentsStore {
  private readonly router = inject(Router);
  private readonly params = toSignal(this.router.routerState.root.queryParamMap, { requireSync: true });

  readonly account = computed(() => Number(this.params().get('account')) || null);
  readonly type = computed(
    () => WRAPPERS.find((w) => w.value === this.params().get('wrapper') && !this.account())?.value ?? null,
  );
  readonly operation = computed(() => Number(this.params().get('operation')) || null);
  /** The picks alone, for links to the other screens of the section. */
  readonly scope = computed<Params>(() => ({
    ...(this.account() ? { account: this.account() } : {}),
    ...(this.type() ? { wrapper: this.type() } : {}),
  }));

  /** One currency for every number of the section. */
  readonly money = signal<Money>(remembered());
  /** What sums are in; the server falls back to zloty while it has no rates. */
  readonly unit = computed(() => this.p()?.currency ?? 'PLN');

  /** Name of the share whose page is open, for the header. */
  readonly share = signal<string | null>(null);
  readonly adding = signal(false);
  /** What the form of a new transaction starts with; null: empty. */
  readonly draft = signal<TradeDraft | null>(null);
  /** A transaction was asked for before there was an account: its window opens once there is one. */
  readonly waiting = signal(false);
  /** The share whose price is being put right, and how. */
  readonly fixing = signal<Holding | null>(null);
  readonly fixingBy = signal<'symbol' | 'typed'>('symbol');
  /** Goes up when something was saved; reads that watch it load again. */
  readonly version = signal(0);

  constructor() {
    effect(() => {
      if (!this.waiting() || !this.accounts().some((a) => a.canChange)) return;
      this.waiting.set(false);
      this.adding.set(true);
    });
    // Prices of new instruments arrive in the background.
    effect((done) => {
      if (!this.portfolio.hasValue() || !this.portfolio.value().syncing) return;
      const timer = setTimeout(() => this.reload(), 2500);
      done(() => clearTimeout(timer));
    });
  }

  readonly portfolio = get<Portfolio>(() => {
    this.version();
    return {
      url: 'investments/portfolio',
      query: { account: this.account(), type: this.type(), money: this.money() },
    };
  });
  /** Every account, while the screens show only some of them. */
  private readonly whole = get<Portfolio>(() => {
    this.version();
    return this.account() || this.type()
      ? { url: 'investments/portfolio', query: { money: this.money() } }
      : undefined;
  });
  /** Last answers stay on screen while new ones load. */
  readonly p = latest(this.portfolio);
  readonly accounts = computed(() =>
    (this.account() || this.type()) && this.whole.hasValue()
      ? this.whole.value().accounts
      : (this.p()?.accounts ?? []),
  );

  /** A transaction needs an account; without one the first step is to add it. */
  add(draft: TradeDraft | null = null) {
    this.draft.set(draft);
    if (this.accounts().some((a) => a.canChange)) return this.adding.set(true);
    this.waiting.set(true);
    void this.router.navigate(['/investments/accounts'], { queryParams: { new: 'regular' } });
  }

  fix(holding: Holding, by: 'symbol' | 'typed') {
    this.fixingBy.set(by);
    this.fixing.set(holding);
  }

  reload() {
    this.version.update((n) => n + 1);
  }

  pickMoney(money: Money) {
    this.money.set(money);
    try {
      localStorage.setItem(KEY, money);
    } catch {
      // Only for this visit then.
    }
  }
  pickAccount(id: number | null) {
    this.go({ account: id ? String(id) : null, wrapper: null });
  }
  pickType(type: Wrapper) {
    this.go({ wrapper: type, account: null });
  }
  /** Opens in the side panel over the current screen; the back button closes it. */
  openOperation(id: number | null) {
    this.go({ operation: id ? String(id) : null }, id === null);
  }

  private go(change: Record<string, string | null>, replaceUrl = true) {
    const url = this.router.parseUrl(this.router.url);
    url.queryParams = Object.fromEntries(
      Object.entries({ ...url.queryParams, ...change }).filter(([, v]) => v !== null),
    );
    void this.router.navigateByUrl(url, { replaceUrl });
  }
}
