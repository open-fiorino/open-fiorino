import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Failure } from '../../core/failure';
import { get, getPage, latest } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Legend,
  money,
  MoneyPipe,
  Pagination,
  percent,
  PercentPipe,
  Pill,
  plural,
  QuantityPipe,
  QuotePipe,
  quote,
  Segmented,
  shortQuote,
  Skeleton,
  Sort,
  SortHead,
  Stat,
  Stats,
  Table,
  TimeChart,
} from '../../ui';
import { AlertsCard } from './alerts-card';
import {
  bondEarly,
  markerOf,
  type Operation,
  type OperationTotals,
  type Position,
  type Range,
  RANGES,
  rangeStart,
  toneOf,
} from './model';
import { OperationsTable } from './operations-table';
import { ResultChart } from './result-chart';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One share: its price with every trade on it, what is held purchase by purchase, the result and the history. */
@Component({
  selector: 'app-asset-page',
  imports: [
    AlertsCard,
    Failure,
    SortHead,
    TranslocoPipe,
    Button,
    Card,
    DayPipe,
    Legend,
    MoneyPipe,
    OperationsTable,
    Pagination,
    PercentPipe,
    Pill,
    QuantityPipe,
    ResultChart,
    Segmented,
    Skeleton,
    Stat,
    Stats,
    Table,
    TimeChart,
    QuotePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (data.error()) {
      <app-failure [of]="data" />
    }
    @if (d(); as d) {
      <ui-card>
        <div class="top">
          <div>
            <p class="meta">{{ d.symbol }}{{ h()?.bond ? ', ' + h()!.bond!.label : '' }}</p>
          </div>
          @if (h(); as h) {
            <div class="price">
              <strong class="num">{{ h.shown.price | quote: h.shown.currency }}</strong>
              <span class="meta">
                @if (h.shown.dayPct; as p) {
                  <span [class.up]="p > 0" [class.down]="p < 0">{{ p | pct: 'sign' }}</span>
                }
                {{ h.priceDate | day }}
                @if (h.priceSource === 'typed') {
                  · {{ 'investments.typedInline' | transloco }}
                } @else if (h.quotedBy) {
                  · {{ h.quotedBy }}
                }
              </span>
              @if (h.canChange && !h.bond && h.quantity > 0) {
                <button uiButton="link" [small]="true" type="button" (click)="store.fix(h, 'typed')">
                  {{ 'investments.typePrice' | transloco }}
                </button>
              }
            </div>
          }
        </div>
        @if (h(); as h) {
          @if (h.quantity > 0) {
            <ui-stats class="ruled">
              <ui-stat
                [label]="'investments.youHave' | transloco"
                [note]="'investments.ofPortfolio' | transloco: { share: (h.share | pct) }"
                >{{ 'investments.shares' | transloco: { quantity: (h.quantity | qty) } }}</ui-stat
              >
              <ui-stat
                [label]="'investments.worthToday' | transloco"
                [note]="'investments.theyCost' | transloco: { value: whole(h.shown.value - h.shown.profit) }"
                >{{ h.shown.value | money: '' : h.shown.currency }}</ui-stat
              >
              <ui-stat [label]="'investments.averageBuyPrice' | transloco">{{
                h.shown.avgCost | money: '' : h.shown.currency
              }}</ui-stat>
              <ui-stat
                [label]="'investments.gain' | transloco"
                [note]="h.shown.profitPct | pct: 'sign'"
                [tone]="tone(h.shown.profit)"
                >{{ h.shown.profit | money: 'sign' : h.shown.currency }}</ui-stat
              >
            </ui-stats>
          } @else {
            <p>
              <ui-pill>{{ 'investments.sold' | transloco }}</ui-pill>
            </p>
          }
          @if (h.bond && h.quantity > 0 && early(h.bond); as text) {
            <p class="meta">{{ text }}</p>
          }
        }
      </ui-card>

      @if (d.prices.length > 1) {
        <ui-segmented [label]="'investments.chart' | transloco" [options]="charts" [(value)]="chart" />
      }
      @if (chart() === 'price' && d.prices.length > 1) {
        <ui-card [heading]="'investments.price' | transloco" [lead]="priceLead()">
          <ui-segmented
            uiCardActions
            [label]="'investments.priceRange' | transloco"
            [options]="ranges()"
            [(value)]="range"
          />
          <ui-time-chart
            [label]="'investments.priceByDay' | transloco: { name: d.name }"
            [name]="'investments.priceInline' | transloco"
            [referenceName]="'investments.averageInline' | transloco"
            [neutral]="true"
            [dates]="dates()"
            [values]="closes()"
            [reference]="average()"
            [markers]="markers()"
            [format]="price()"
            [axis]="priceAxis"
            [height]="280"
          />
          <ui-legend [items]="legend()" />
        </ui-card>
      } @else {
        <app-result-chart [instrument]="instrument()" />
      }

      @if (h() && !h()!.bond) {
        <app-alerts-card [instrument]="instrument()" />
      }

      @if (d.lots.length) {
        <ui-card [heading]="'investments.lotsHeld' | transloco" data-testid="lots">
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="lotSort" key="date" down>
                    {{ 'investments.bought' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="lotSort" key="quantity">
                    {{ 'investments.quantityShort' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="lotSort" key="price">
                    {{ 'investments.buyPrice' | transloco }}
                  </th>
                  <th scope="col" class="right extra" [uiSort]="lotSort" key="cost">
                    {{ 'investments.cost' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="lotSort" key="value">
                    {{ 'investments.worthToday' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="lotSort" key="result">
                    {{ 'investments.gain' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="lotSort" key="resultPct">
                    {{ 'investments.gainPercent' | transloco }}
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (l of lots(); track l.id) {
                  <tr>
                    <th scope="row" class="lead">
                      @if (l.id > 0) {
                        <button type="button" class="open" (click)="store.openOperation(l.id)">
                          {{ l.date | day }}
                        </button>
                      } @else {
                        {{ l.date | day }}
                      }
                      <span class="sub">{{ days(l.days) }} · {{ l.account }}</span>
                      <span class="sub phone-only">{{
                        'investments.lotLine'
                          | transloco: { quantity: (l.quantity | qty), price: (l.price | quote: d.currency) }
                      }}</span>
                    </th>
                    <td class="right" [attr.data-label]="'investments.quantityShort' | transloco">
                      {{ l.quantity | qty }}
                    </td>
                    <td class="right" [attr.data-label]="'investments.buyPrice' | transloco">
                      {{ l.price | quote: d.currency }}
                    </td>
                    <td class="right extra">{{ l.cost | money: '' : d.currency }}</td>
                    <td class="right" [attr.data-label]="'investments.worthToday' | transloco">
                      {{ l.value | money: '' : d.currency }}
                    </td>
                    <td class="right key nowrap" [class.up]="l.result > 0" [class.down]="l.result < 0">
                      <strong>{{ l.result | money: 'sign' : d.currency }}</strong>
                    </td>
                    <td
                      class="right nowrap"
                      [attr.data-label]="'investments.gainPercent' | transloco"
                      [class.up]="l.result > 0"
                      [class.down]="l.result < 0"
                    >
                      {{ l.resultPct | pct: 'sign' }}
                    </td>
                  </tr>
                }
              </tbody>
              @if (d.lots.length > 1) {
                <tfoot>
                  <tr>
                    <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                    <td class="right" [attr.data-label]="'investments.quantityShort' | transloco">
                      {{ lotSum(d.lots, 'quantity') | qty }}
                    </td>
                    <td></td>
                    <td class="right extra">{{ lotSum(d.lots, 'cost') | money: '' : d.currency }}</td>
                    <td class="right" [attr.data-label]="'investments.worthToday' | transloco">
                      {{ lotSum(d.lots, 'value') | money: '' : d.currency }}
                    </td>
                    <td class="right key nowrap">
                      {{ lotSum(d.lots, 'result') | money: 'sign' : d.currency }}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              }
            </table>
          </ui-table>
          <ui-pagination [(page)]="lotsPage" [total]="d.lots.length" [pageSize]="LOTS" />
        </ui-card>
      }

      @if (operations(); as r) {
        <ui-card [heading]="'investments.history' | transloco: { total: r.total }">
          <app-operations-table [rows]="r.items" [listSort]="sort" [totals]="r.totals" />
          <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
        </ui-card>
      }
    } @else if (!data.error()) {
      <ui-card><ui-skeleton [block]="320" /></ui-card>
    }
  `,
  styles: `
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px 24px;
    }
    h2 {
      font-size: var(--type-xl);
      overflow-wrap: anywhere;
    }
    .price {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
    .price strong {
      font-size: var(--type-xl);
      line-height: 1.2;
    }
  `,
})
export class AssetPage {
  protected readonly lotSort = new Sort('date');
  protected readonly store = inject(InvestmentsStore);
  /** From the address. */
  readonly id = input.required<string>();
  protected readonly instrument = computed(() => Number(this.id()));
  protected readonly tone = toneOf;
  protected readonly early = bondEarly;
  protected readonly whole = (x: number) =>
    money(x, { digits: 0, currency: this.h()?.shown.currency ?? 'PLN' });
  protected readonly days = (n: number) => (n ? plural(n, 'common.dayCount') : tr('investments.todayInline'));

  protected readonly data = get<Position>(() => {
    this.store.version();
    return {
      url: `investments/instruments/${this.instrument()}`,
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  protected readonly d = latest(this.data);
  protected readonly h = computed(() =>
    this.store.p()?.holdings.find((h) => h.instrumentId === this.instrument()),
  );

  protected readonly range = signal<Range>('all');
  protected readonly ranges = computed(() => {
    const first = this.d()?.prices[0]?.date;
    const years = first ? (Date.now() - Date.parse(first)) / 31_557_600_000 : 0;
    return RANGES.filter((r) => (r.value !== '5y' || years > 5) && (r.value !== '1y' || years > 1));
  });
  private readonly prices = computed(() => {
    const all = this.d()?.prices ?? [];
    return all.slice(
      rangeStart(
        all.map((p) => p.date),
        this.range(),
      ),
    );
  });
  protected readonly dates = computed(() => this.prices().map((p) => p.date));
  protected readonly closes = computed(() => this.prices().map((p) => p.close));
  protected readonly average = computed(() => {
    const paid = this.h()?.shown.avgCost;
    return paid ? this.prices().map(() => paid) : null;
  });
  protected readonly markers = computed(() =>
    (this.d()?.trades ?? []).map((t) => markerOf({ ...t, symbol: '' }, false, this.d()!.currency)),
  );
  protected readonly legend = computed(() => [
    { kind: 'line' as const, label: tr('investments.closingPrice') },
    ...(this.average() ? [{ kind: 'dash' as const, label: tr('investments.averageBuyPrice') }] : []),
    { kind: 'buy' as const, label: tr('investments.buy') },
    ...(this.markers().some((m) => m.kind === 'sell')
      ? [{ kind: 'sell' as const, label: tr('investments.sell') }]
      : []),
  ]);
  protected readonly price = computed(() => {
    const currency = this.d()?.currency ?? 'PLN';
    return (x: number) => quote(x, { currency });
  });
  protected readonly priceAxis = shortQuote;
  protected readonly priceLead = computed(() => {
    const p = this.prices();
    const [a, b] = [p[0]?.close, p.at(-1)?.close];
    return a && b ? tr('investments.changeInRange', { change: percent(b / a - 1, { sign: true }) }) : '';
  });

  protected readonly charts = [
    { value: 'price' as const, label: tr('investments.price') },
    { value: 'result' as const, label: tr('investments.yourResult') },
  ];
  protected readonly chart = signal<'price' | 'result'>('price');

  protected lotSum(lots: Position['lots'], key: 'quantity' | 'cost' | 'value' | 'result') {
    const sum = lots.reduce((s, l) => s + l[key], 0);
    return Math.round(sum * 1e6) / 1e6;
  }
  protected readonly LOTS = 6;
  protected readonly lotsPage = linkedSignal<unknown, number>({
    source: () => [this.instrument(), this.store.scope(), this.lotSort.order()],
    computation: () => 1,
  });
  protected readonly lots = computed(() =>
    this.lotSort
      .rows(this.d()?.lots ?? [])
      .slice((this.lotsPage() - 1) * this.LOTS, this.lotsPage() * this.LOTS),
  );

  protected readonly sort = new Sort('-time');
  protected readonly size = 10;
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.instrument(), this.store.scope(), this.sort.order()],
    computation: () => 1,
  });
  private readonly list = getPage<Operation, OperationTotals | null>(() => {
    this.store.version();
    return {
      url: 'investments/operations',
      query: {
        instrument: this.instrument(),
        account: this.store.account(),
        accountType: this.store.type(),
        money: this.store.money(),
        page: this.page(),
        pageSize: this.size,
        sort: this.sort.order(),
      },
    };
  });
  protected readonly operations = latest(this.list);

  constructor() {
    effect(() => this.store.share.set(this.d()?.name ?? null));
    inject(DestroyRef).onDestroy(() => this.store.share.set(null));
  }
}
