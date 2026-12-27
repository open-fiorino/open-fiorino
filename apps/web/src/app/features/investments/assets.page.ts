import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { get, latest } from '../../core/api';
import { Failure } from '../../core/failure';
import { urlState } from '../../core/url-state';
import {
  Card,
  day,
  Empty,
  type MapItem,
  money,
  MoneyPipe,
  Segmented,
  Skeleton,
  Sort,
  Stat,
  Stats,
  Treemap,
} from '../../ui';
import { Sign } from '../badges/sign';
import { MixCards } from './mix-cards';
import { HoldingsTable } from './holdings-table';
import { type AssetClass, CLASS_NAMES, type Holding, type Mix, ticker } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Many currencies compare in the one sums are in. */
const SORT_BY: Record<string, (h: Holding) => string | number | null> = {
  avgCost: (h) => h.avgCost,
  session: (h) => h.shown.dayPct,
  profit: (h) => (h.quantity > 0 ? h.profit : h.total),
  percent: (h) => (h.quantity > 0 ? h.shown.profitPct : null),
};

/** Everything owned now with the free cash: a list, a map of sizes and changes, or what it is made of. */
@Component({
  selector: 'app-assets-page',
  imports: [
    Failure,
    TranslocoPipe,
    Card,
    Empty,
    HoldingsTable,
    MixCards,
    MoneyPipe,
    Segmented,
    Sign,
    Skeleton,
    Stat,
    Stats,
    Treemap,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (view() === 'mix') {
      @if (mixes.error()) {
        <app-failure [of]="mixes" />
      } @else if (mix(); as m) {
        @if (m.total > 0) {
          <app-mix-cards [mix]="m" (changed)="store.reload()" />
        } @else {
          <ui-card>
            <ui-empty
              small
              scene="nothingToSplit"
              [heading]="'investments.nothingToSplit' | transloco"
              [text]="'investments.nothingToSplitText' | transloco"
            />
          </ui-card>
        }
      } @else {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    } @else {
      <ui-card [tint]="true">
        <ui-stats>
          <ui-stat [label]="'common.total' | transloco" [note]="count()">{{
            total() | money: '' : store.unit()
          }}</ui-stat>
          @for (c of classes(); track c.key) {
            <ui-stat [label]="c.label" [note]="c.note">{{ c.value | money: '' : store.unit() }}</ui-stat>
          }
        </ui-stats>
      </ui-card>

      <ui-card [heading]="'investments.whatIsHeld' | transloco" [lead]="priced()">
        <div class="controls">
          @if (filters().length > 2) {
            <ui-segmented
              [label]="'common.kind' | transloco"
              [options]="filters()"
              [value]="kind()"
              (valueChange)="go({ kind: $event })"
            />
          }
          @if (view() === 'map') {
            <ui-segmented
              [label]="'investments.color' | transloco"
              [options]="colors"
              [value]="color()"
              (valueChange)="go({ color: $event })"
            />
          }
        </div>
        @if (view() === 'list') {
          <app-holdings-table [holdings]="shown()" [sort]="sort" />
          <app-sign of="patience" />
        } @else {
          <ui-treemap
            [label]="'investments.portfolioMap' | transloco"
            [items]="map()"
            [full]="color() === 'session' ? 0.03 : 0.3"
            [query]="store.scope()"
          />
          <p class="meta">
            {{ 'investments.mapExplained' | transloco }}
          </p>
        }
      </ui-card>
    }
  `,
  styles: `
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
  `,
})
export class AssetsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly colors = [
    { value: 'session' as const, label: tr('investments.lastSession') },
    { value: 'result' as const, label: tr('investments.sinceBuy') },
  ];
  private readonly url = urlState({ view: 'list', kind: '', order: '-value', color: 'session' });
  protected readonly view = computed(() => {
    const { view } = this.url();
    return view === 'map' || view === 'mix' ? view : 'list';
  });
  protected readonly color = computed(() => (this.url().color === 'result' ? 'result' : 'session'));
  protected readonly sort = new Sort('-value', {
    get: () => this.url().order,
    set: (order) => this.go({ order }),
  });
  protected readonly kind = computed(() => this.url().kind);

  protected readonly mixes = get<Mix>(() => {
    this.store.version();
    return {
      url: 'investments/mix',
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  protected readonly mix = latest(this.mixes);
  private readonly classOf = computed(
    () => new Map<number, AssetClass>(this.mix()?.instruments.map((i) => [i.instrumentId, i.assetClass])),
  );
  private readonly held = computed(() => (this.store.p()?.holdings ?? []).filter((h) => h.quantity > 0));

  protected readonly total = computed(
    () => this.mix()?.total ?? this.held().reduce((s, h) => s + h.value, 0),
  );
  protected readonly count = computed(() => tr('investments.heldCount', { length: this.held().length }));
  protected readonly priced = computed(() => {
    const last = this.held().reduce(
      (d, h) => (h.priceSource !== 'traded' && h.priceDate > d ? h.priceDate : d),
      '',
    );
    return last ? tr('investments.pricesOf', { last: day(last) }) : '';
  });
  protected readonly classes = computed(() =>
    (this.mix()?.classes ?? [])
      .filter((c) => c.value > 0)
      .map((c) => ({
        key: c.key,
        label: c.key === 'cash' ? tr('investments.freeCash') : CLASS_NAMES[c.key],
        value: c.value,
        note: tr('investments.ofTotal', { share: Math.round(c.share * 100) }),
      })),
  );
  protected readonly filters = computed(() => [
    { value: '', label: tr('common.all') },
    ...(['stock', 'fund', 'bond'] as const)
      .filter((k) => [...this.classOf().values()].includes(k))
      .map((k) => ({ value: k as string, label: CLASS_NAMES[k] })),
  ]);
  /** Sold ones go along: the table keeps them behind a button. */
  protected readonly shown = computed(() => {
    const kind = this.kind();
    const some = (this.store.p()?.holdings ?? []).filter(
      (h) => !kind || this.classOf().get(h.instrumentId) === kind,
    );
    return this.sort.rows(some, SORT_BY);
  });
  protected readonly map = computed<MapItem[]>(() =>
    this.shown()
      .filter((h) => h.value > 0)
      .map((h) => ({
        id: h.instrumentId,
        label: ticker(h.symbol),
        name: `${h.name}, ${money(h.value, { digits: 0, currency: this.store.unit() })}`,
        value: h.value,
        change: this.color() === 'session' ? h.shown.dayPct : h.shown.profitPct,
        path: `/investments/assets/${h.instrumentId}`,
      })),
  );

  protected go(change: Partial<ReturnType<typeof this.url>>) {
    this.url.update((u) => ({ ...u, ...change }));
  }
}
