import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get, getPage, latest } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Icon,
  Legend,
  money,
  MoneyPipe,
  Notice,
  Pagination,
  percent,
  PercentPipe,
  Pill,
  plural,
  QuantityPipe,
  Segmented,
  Skeleton,
  Stat,
  Stats,
  Table,
  TimeChart,
} from '../../ui';
import { markerOf, type Operation, type Position, type Range, RANGES, rangeStart, toneOf } from './model';
import { OperationsTable } from './operations-table';
import { ResultChart } from './result-chart';
import { InvestmentsStore } from './store';

/** One share: its price with every trade on it, what is held purchase by purchase, the result and the history. */
@Component({
  selector: 'app-asset-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Icon,
    Legend,
    MoneyPipe,
    Notice,
    OperationsTable,
    Pagination,
    PercentPipe,
    Pill,
    QuantityPipe,
    ResultChart,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    Stats,
    Table,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <a uiButton="link" routerLink="/inwestycje/aktywa" [queryParams]="store.scope()" class="back"
      ><ui-icon name="left" />Aktywa</a
    >
    @if (data.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (d(); as d) {
      <ui-card [wash]="true">
        <div class="top">
          <div>
            <h2>{{ d.name }}</h2>
            <p class="meta">{{ d.symbol }}{{ h()?.bond ? ', ' + h()!.bond!.label : '' }}</p>
          </div>
          @if (h(); as h) {
            <div class="price">
              <strong class="num">{{
                h.quote ? (h.quote.price | money: '' : h.quote.currency) : (h.price | money)
              }}</strong>
              <span class="meta">
                @if (h.day; as s) {
                  <span [class.up]="s.change > 0" [class.down]="s.change < 0">{{ s.pct | pct: 'sign' }}</span>
                }
                {{ h.priceDate | day }}
              </span>
            </div>
          }
        </div>
        @if (h(); as h) {
          @if (h.quantity > 0) {
            <ui-stats class="ruled">
              <ui-stat label="Masz" [note]="(h.share | pct) + ' portfela'"
                >{{ h.quantity | qty }} szt.</ui-stat
              >
              <ui-stat label="Warte dziś" [note]="'kosztowały ' + whole(h.cost)">{{
                h.value | money
              }}</ui-stat>
              <ui-stat label="Średnia cena zakupu">{{
                h.quote ? (h.quote.avgCost | money: '' : h.quote.currency) : (h.avgCost | money)
              }}</ui-stat>
              <ui-stat label="Zysk lub strata" [note]="h.profitPct | pct: 'sign'" [tone]="tone(h.profit)">{{
                h.profit | money: 'sign'
              }}</ui-stat>
            </ui-stats>
          } @else {
            <p><ui-pill>Sprzedane</ui-pill></p>
          }
        }
      </ui-card>

      @if (d.prices.length > 1) {
        <ui-segmented label="Wykres" [options]="charts" [(value)]="chart" />
      }
      @if (chart() === 'price' && d.prices.length > 1) {
        <ui-card heading="Cena" [lead]="priceLead()">
          <ui-segmented uiCardActions label="Okres ceny" [options]="ranges()" [(value)]="range" />
          <ui-time-chart
            [label]="'Cena ' + d.name + ' dzień po dniu'"
            name="cena"
            referenceName="średnia cena zakupu"
            [neutral]="true"
            [dates]="dates()"
            [values]="closes()"
            [reference]="average()"
            [markers]="markers()"
            [format]="price()"
            [height]="280"
          />
          <ui-legend [items]="legend()" />
        </ui-card>
      } @else {
        <app-result-chart [instrument]="instrument()" />
      }

      @if (d.lots.length) {
        <ui-card
          heading="Zakupy, które nadal masz"
          lead="Każdy osobno, bo sprzedają się od najstarszego."
          data-testid="lots"
        >
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col">Kupione</th>
                  <th scope="col" class="right">Sztuki</th>
                  <th scope="col" class="right">Cena zakupu</th>
                  <th scope="col" class="right">Koszt</th>
                  <th scope="col" class="right">Warte dziś</th>
                  <th scope="col" class="right">Zysk lub strata</th>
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
                      <span class="sub phone-only"
                        >{{ l.quantity | qty }} szt. po {{ l.price | money: '' : d.currency }}</span
                      >
                    </th>
                    <td class="right" data-label="Sztuki">{{ l.quantity | qty }}</td>
                    <td class="right" data-label="Cena zakupu">{{ l.price | money: '' : d.currency }}</td>
                    <td class="right" data-label="Koszt">{{ l.cost | money }}</td>
                    <td class="right" data-label="Warte dziś">{{ l.value | money }}</td>
                    <td class="right key">
                      <span [class.up]="l.result > 0" [class.down]="l.result < 0"
                        ><strong>{{ l.result | money: 'sign' }}</strong
                        ><span class="sub">{{ l.resultPct | pct: 'sign' }}</span></span
                      >
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
          <ui-pagination [(page)]="lotsPage" [total]="d.lots.length" [pageSize]="LOTS" />
        </ui-card>
      }

      @if (operations(); as r) {
        <ui-card [heading]="'Historia (' + r.total + ')'">
          <app-operations-table [rows]="r.items" />
          <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
        </ui-card>
      }
    } @else if (!data.error()) {
      <ui-card><ui-skeleton [block]="320" /></ui-card>
    }
  `,
  styles: `
    .back {
      align-self: flex-start;
    }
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
    }
    .price strong {
      font-size: var(--type-xl);
      line-height: 1.2;
    }
  `,
})
export class AssetPage {
  protected readonly store = inject(InvestmentsStore);
  /** From the address. */
  readonly id = input.required<string>();
  protected readonly instrument = computed(() => Number(this.id()));
  protected readonly errorText = errorText;
  protected readonly tone = toneOf;
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly days = (n: number) => (n ? plural(n, 'dzień', 'dni', 'dni') : 'dziś');

  protected readonly data = get<Position>(() => {
    this.store.version();
    return {
      url: `investments/instruments/${this.instrument()}`,
      query: { account: this.store.account(), type: this.store.type() },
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
    const paid = this.h()?.quote?.avgCost;
    return paid ? this.prices().map(() => paid) : null;
  });
  protected readonly markers = computed(() =>
    (this.d()?.trades ?? []).map((t) => markerOf({ ...t, symbol: '' }, false)),
  );
  protected readonly legend = computed(() => [
    { kind: 'line' as const, label: 'Cena zamknięcia' },
    ...(this.average() ? [{ kind: 'dash' as const, label: 'Średnia cena zakupu' }] : []),
    { kind: 'filled' as const, label: 'Zakup' },
    ...(this.markers().some((m) => m.kind === 'sell')
      ? [{ kind: 'hollow' as const, label: 'Sprzedaż' }]
      : []),
  ]);
  protected readonly price = computed(() => {
    const currency = this.d()?.currency ?? 'PLN';
    return (x: number) => money(x, { currency });
  });
  protected readonly priceLead = computed(() => {
    const p = this.prices();
    const [a, b] = [p[0]?.close, p.at(-1)?.close];
    return a && b ? `${percent(b / a - 1, { sign: true })} w pokazanym okresie` : '';
  });

  protected readonly charts = [
    { value: 'price' as const, label: 'Cena' },
    { value: 'result' as const, label: 'Twój wynik' },
  ];
  protected readonly chart = signal<'price' | 'result'>('price');

  protected readonly LOTS = 6;
  protected readonly lotsPage = linkedSignal<unknown, number>({
    source: () => [this.instrument(), this.store.scope()],
    computation: () => 1,
  });
  protected readonly lots = computed(() =>
    (this.d()?.lots ?? []).slice((this.lotsPage() - 1) * this.LOTS, this.lotsPage() * this.LOTS),
  );

  protected readonly size = 10;
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.instrument(), this.store.scope()],
    computation: () => 1,
  });
  private readonly list = getPage<Operation>(() => {
    this.store.version();
    return {
      url: 'investments/operations',
      query: {
        instrument: this.instrument(),
        account: this.store.account(),
        accountType: this.store.type(),
        page: this.page(),
        pageSize: this.size,
      },
    };
  });
  protected readonly operations = latest(this.list);
}
