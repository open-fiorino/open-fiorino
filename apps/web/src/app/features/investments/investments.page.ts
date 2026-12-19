import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
import {
  Button,
  capital,
  Card,
  day,
  Details,
  Empty,
  Field,
  Icon,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  PageHeader,
  percent,
  PercentPipe,
  Segmented,
  short,
  Skeleton,
  Stat,
  Table,
  TimeChart,
  UiInput,
} from '../../ui';
import { AccountGroups } from './account-groups';
import { AddTradeDialog } from './add-trade-dialog';
import { DividendsCard } from './dividends-card';
import { SalesCard } from './sales-card';
import { MixCards } from './mix-cards';
import { BenchmarkDialog } from './mix-dialogs';
import { HoldingsTable } from './holdings-table';
import {
  byYear,
  type Holding,
  markerOf,
  type Mix,
  type Mode,
  type Period,
  type Portfolio,
  profitAt,
  profitShareAt,
  type Range,
  RANGES,
  rangeStart,
  type Series,
  type Wrapper,
  WRAPPERS,
} from './model';
import { PeriodsList } from './periods-list';
import { PriceSourceDialog } from './price-source-dialog';
import { ReliefBars } from '../tax/relief-bars';

@Component({
  selector: 'app-investments-page',
  imports: [
    AccountGroups,
    AddTradeDialog,
    BenchmarkDialog,
    Button,
    Card,
    Details,
    DividendsCard,
    SalesCard,
    Empty,
    Field,
    FormsModule,
    HoldingsTable,
    Icon,
    Legend,
    MixCards,
    MoneyPipe,
    Notice,
    PageHeader,
    PercentPipe,
    PeriodsList,
    PriceSourceDialog,
    ReliefBars,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    Table,
    TimeChart,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './investments.page.html',
  styles: `
    .scope {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(220px, 320px);
      align-items: center;
      gap: 12px 18px;
    }
    .scope ui-field:only-child {
      max-width: 320px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .stale {
      opacity: 0.5;
      transition: opacity 0.2s 0.2s;
    }
    label.check {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      font-size: 0.875rem;
      cursor: pointer;
    }
    label.check.off {
      color: var(--text-2);
      cursor: default;
    }
    .check input {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--action);
    }
    @media (max-width: 760px) {
      .scope {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class InvestmentsPage {
  /** Ranges longer than the history would show the same as the whole. */
  protected readonly ranges = computed(() => {
    const first = this.s()?.dates[0];
    const years = first ? (Date.now() - Date.parse(first)) / 31_557_600_000 : 0;
    return RANGES.filter((r) => (r.value !== '5y' || years > 5) && (r.value !== '1y' || years > 1));
  });
  protected readonly views = [
    { value: 'profit' as const, label: 'Zysk i strata' },
    { value: 'value' as const, label: 'Wartość i koszt' },
  ];
  protected readonly units = computed(() => [
    { value: 'pln' as const, label: this.currencies().length > 1 ? 'kwota' : 'zł' },
    { value: 'pct' as const, label: '%' },
  ]);
  protected readonly errorText = errorText;
  protected readonly canWrite = inject(Auth).canWrite;

  private readonly url = urlState({
    konto: '',
    typ: '',
    walor: '',
    widok: 'profit',
    okres: 'all',
    waluta: '',
  });
  protected readonly account = computed(() => Number(this.url().konto) || null);
  protected readonly type = computed(
    () => WRAPPERS.find((w) => w.value === this.url().typ && !this.account())?.value ?? null,
  );
  protected readonly instrument = computed(() => Number(this.url().walor) || null);
  protected readonly view = computed(() => (this.url().widok === 'value' ? 'value' : 'profit'));
  protected readonly unit = signal<'pln' | 'pct'>('pln');
  protected readonly range = computed(() => RANGES.find((r) => r.value === this.url().okres)?.value ?? 'all');
  /** A stretch picked from the list of periods; wins over `range` until the range changes. */
  protected readonly zoom = linkedSignal<Range | number | null, Period | null>({
    source: () => this.range(),
    computation: () => null,
  });
  protected readonly withClosed = signal(true);
  /** Off at first: the second line makes the result harder to read. */
  protected readonly withMarket = signal(false);
  protected readonly marketAllowed = computed(
    () => !!this.s()?.market?.values && this.view() === 'profit' && this.mode() === 'total',
  );
  protected readonly mode = computed<Mode>(() => (this.withClosed() ? 'total' : 'open'));
  protected readonly real = signal(false);
  protected readonly realOn = computed(() => this.real() && !!this.p()?.inflation);
  protected readonly realAllowed = computed(() => !!this.p()?.inflation && this.currency() === 'PLN');
  protected readonly longMonth = longMonth;
  protected readonly money = money;

  protected readonly adding = signal(false);
  protected readonly fixing = signal(false);
  protected readonly choosing = signal(false);
  protected readonly fixed = signal<Holding | null>(null);

  protected readonly portfolio = get<Portfolio>(() => ({
    url: 'investments/portfolio',
    query: { account: this.account(), type: this.type() },
  }));
  /** Every account with its value, for the list of accounts while the page shows only some. */
  private readonly whole = get<Portfolio>(() =>
    this.account() || this.type() ? { url: 'investments/portfolio' } : undefined,
  );
  protected readonly series = get<Series>(() => ({
    url: 'investments/series',
    query: {
      account: this.account(),
      type: this.type(),
      instrument: this.instrument(),
      real: this.realOn() ? 1 : null,
      currency: this.url().waluta || null,
    },
  }));

  protected readonly mixes = get<Mix>(() => ({
    url: 'investments/mix',
    query: { account: this.account(), type: this.type() },
  }));

  /** Last answers stay on screen while new ones load. */
  protected readonly p = latest(this.portfolio);
  protected readonly m = latest(this.mixes);
  protected readonly s = latest(this.series);

  protected readonly currency = computed(() => this.s()?.currency ?? 'PLN');
  protected readonly currencies = computed(() =>
    (this.s()?.currencies ?? []).map((c) => ({ value: c, label: this.unitLabel(c) })),
  );

  protected readonly allAccounts = computed(() =>
    (this.account() || this.type()) && this.whole.hasValue()
      ? this.whole.value().accounts
      : (this.p()?.accounts ?? []),
  );
  protected readonly statedShown = computed(() =>
    this.allAccounts().some(
      (a) =>
        a.stated && (this.account() ? a.id === this.account() : !this.type() || a.wrapper === this.type()),
    ),
  );
  protected readonly types = computed(() => {
    const present = new Set(this.allAccounts().map((a) => a.wrapper));
    return [
      { value: null as Wrapper | null, label: 'Wszystkie' },
      ...WRAPPERS.filter((w) => present.has(w.value)).map((w) => ({
        value: w.value as Wrapper | null,
        label: w.label === 'Zwykły rachunek' ? 'Zwykłe' : w.label,
      })),
    ];
  });
  protected readonly picked = computed(() =>
    this.p()?.holdings.find((h) => h.instrumentId === this.instrument()),
  );

  private readonly window = computed(() => {
    const dates = this.s()?.dates ?? [];
    const z = this.zoom();
    if (!z) return [rangeStart(dates, this.range()), dates.length];
    const a = dates.findIndex((d) => d >= z.from);
    const b = dates.findIndex((d) => d > z.to);
    // A little of what was before and after, so the crossing of zero is visible.
    const pad = Math.max(3, Math.round(((b < 0 ? dates.length : b) - a) * 0.05));
    return [Math.max(0, a - pad), b < 0 ? dates.length : Math.min(dates.length, b + pad)];
  });
  private readonly cut = <T>(list: T[]) => list.slice(this.window()[0], this.window()[1]);

  protected readonly dates = computed(() => this.cut(this.s()?.dates ?? []));
  protected readonly profit = computed(() => {
    const s = this.s();
    if (!s) return [];
    const at = this.unit() === 'pct' ? profitShareAt : profitAt;
    return this.cut(s.dates.map((_, i) => at(s, i, this.mode())));
  });
  protected readonly values = computed(() => this.cut(this.s()?.value ?? []));
  /** The market line, only where it compares like with like: the whole result in zloty. */
  protected readonly market = computed(() => {
    const s = this.s();
    const line = s?.market?.values;
    if (!s || !line || !this.withMarket() || this.view() !== 'profit' || this.mode() !== 'total') return null;
    const pct = this.unit() === 'pct';
    return this.cut(line.map((x, i) => (pct ? (s.bought[i] > 0 ? x / s.bought[i] : 0) : x)));
  });
  /** What the market line is, while it shows, or why there is none yet. */
  protected readonly marketNote = computed(() => {
    const m = this.s()?.market;
    return m && (this.market() || !m.values) ? m : null;
  });
  protected readonly marketNow = computed(() => {
    const s = this.s();
    const line = s?.market?.values;
    if (!s?.market || !line?.length) return null;
    const i = line.length - 1;
    return { symbol: s.market.symbol, value: line[i], diff: profitAt(s, i, 'total') - line[i] };
  });
  protected readonly costs = computed(() => this.cut(this.s()?.cost ?? []));
  protected readonly markers = computed(() =>
    (this.s()?.trades ?? []).map((t) => markerOf(t, this.instrument() === null, this.currency())),
  );

  protected readonly shortAxis = short;
  protected readonly legend = computed<LegendItem[]>(() => {
    const kinds = new Set(this.markers().map((m) => m.kind));
    return [
      ...(this.view() === 'value'
        ? [
            { kind: 'line' as const, label: 'Wartość akcji' },
            {
              kind: 'dash' as const,
              label: this.s()?.real ? 'Ile kosztowały po inflacji' : 'Ile kosztowały',
            },
          ]
        : []),
      ...(this.market() ? [{ kind: 'dash' as const, label: `Rynek: ${this.s()!.market!.symbol}` }] : []),
      ...(kinds.has('buy') ? [{ kind: 'filled' as const, label: 'Zakup' }] : []),
      ...(kinds.has('sell') ? [{ kind: 'hollow' as const, label: 'Sprzedaż' }] : []),
    ];
  });
  protected readonly plain = computed(() => {
    const currency = this.currency();
    return (x: number) => money(x, { digits: 0, currency });
  });
  protected readonly format = computed(() => {
    const currency = this.currency();
    return this.unit() === 'pct'
      ? (x: number) => percent(x, { sign: true })
      : (x: number) => money(x, { digits: 0, sign: true, currency });
  });
  protected readonly axis = computed(() =>
    this.unit() === 'pct' ? (x: number) => percent(x, { digits: 0 }) : undefined,
  );
  protected readonly extra = computed(() => {
    const s = this.s();
    const from = this.window()[0];
    if (!s) return null;
    const currency = s.currency;
    return (i: number) => {
      const k = i + from;
      if (this.view() === 'value') {
        const p = profitAt(s, k, 'open');
        return [
          { label: p < 0 ? 'strata' : 'zysk', value: money(p, { digits: 0, sign: true, currency }), tone: p },
        ];
      }
      return [
        { label: 'wartość', value: money(s.value[k], { digits: 0, currency }) },
        {
          label: s.real ? 'koszt po inflacji' : 'koszt zakupu',
          value: money(s.cost[k], { digits: 0, currency }),
        },
      ];
    };
  });

  protected readonly now = computed(() => {
    const s = this.s();
    if (!s?.dates.length) return null;
    const i = s.dates.length - 1;
    const total = profitAt(s, i, this.mode());
    const [from, to] = this.window();
    const start = from > 0 ? profitAt(s, from, this.mode()) : 0;
    return {
      total,
      share: profitShareAt(s, i, this.mode()),
      value: s.value[i],
      cost: s.cost[i],
      open: s.value[i] - s.cost[i],
      realized: s.realized[i],
      income: s.income[i],
      since: s.dates[0],
      inRange: from > 0 && !this.zoom() ? profitAt(s, to - 1, this.mode()) - start : null,
    };
  });
  protected readonly title = computed(() => {
    const n = this.now();
    if (!n) return '';
    const who = this.picked()?.name;
    const amount = money(Math.abs(n.total), { digits: 0, currency: this.currency() });
    const sign = Math.abs(n.total) < 0.5 ? 'na zero' : `${amount} na ${n.total > 0 ? 'plusie' : 'minusie'}`;
    const text = this.s()?.real ? `${sign} po inflacji` : sign;
    return who ? `${who}: ${text}` : capital(text);
  });
  protected readonly lead = computed(() => {
    const n = this.now();
    if (!n) return '';
    const base = `${percent(n.share, { sign: true })} od ${day(n.since)}`;
    return n.inRange === null
      ? base
      : `${base}; w wybranym okresie ${money(n.inRange, { digits: 0, sign: true, currency: this.currency() })}`;
  });
  protected readonly periods = computed(() => this.s()?.periods[this.mode()] ?? []);
  protected readonly years = computed(() => {
    const s = this.s();
    return s ? byYear(s, this.mode()) : [];
  });
  protected readonly today = day(new Date().toISOString());

  constructor() {
    // Prices of new instruments arrive in the background.
    effect((done) => {
      if (!this.portfolio.hasValue() || !this.portfolio.value().syncing) return;
      const timer = setTimeout(() => this.reload(), 2500);
      done(() => clearTimeout(timer));
    });
  }

  private readonly sales = viewChild(SalesCard);
  private readonly dividends = viewChild(DividendsCard);

  protected reload() {
    this.sales()?.reload();
    this.dividends()?.reload();
    this.portfolio.reload();
    this.whole.reload();
    this.series.reload();
    this.mixes.reload();
  }

  protected go(change: Partial<ReturnType<typeof this.url>>) {
    this.url.update((u) => ({ ...u, ...change }));
  }

  protected setAccount(id: number | null) {
    this.go({ konto: String(id ?? ''), typ: '', walor: '', waluta: '' });
    this.zoom.set(null);
  }

  protected setType(type: Wrapper | null) {
    this.go({ typ: type ?? '', konto: '', walor: '', waluta: '' });
    this.zoom.set(null);
  }

  protected setInstrument(id: number | null) {
    this.go({ walor: String(id ?? ''), waluta: '' });
    this.zoom.set(null);
  }

  protected show(h: Holding, top: HTMLElement) {
    this.setInstrument(h.instrumentId);
    top.scrollIntoView({ block: 'start' });
  }

  protected showPeriod(p: Period, top: HTMLElement) {
    this.go({ widok: 'profit' });
    this.zoom.set(p);
    top.scrollIntoView({ block: 'start' });
  }

  protected unitLabel(c: string) {
    return c === 'PLN' ? 'zł' : c;
  }

  protected fix(h: Holding) {
    this.fixed.set(h);
    this.fixing.set(true);
  }
}
