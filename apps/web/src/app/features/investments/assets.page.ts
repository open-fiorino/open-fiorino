import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { get, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import { Card, day, type MapItem, money, MoneyPipe, Segmented, Sort, Stat, Stats, Treemap } from '../../ui';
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

/** Everything owned now, as a list or as a map of sizes and changes, with the free cash. */
@Component({
  selector: 'app-assets-page',
  imports: [TranslocoPipe, Card, HoldingsTable, MoneyPipe, Segmented, Stat, Stats, Treemap],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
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
      <ui-segmented
        uiCardActions
        [label]="'common.view' | transloco"
        [options]="views"
        [value]="view()"
        (valueChange)="go({ view: $event })"
      />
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
        <app-holdings-table [holdings]="shown()" [sort]="sort" (fix)="store.fixing.set($event)" />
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
  protected readonly views = [
    { value: 'list' as const, label: tr('common.list') },
    { value: 'map' as const, label: tr('investments.map') },
  ];
  protected readonly colors = [
    { value: 'session' as const, label: tr('investments.lastSession') },
    { value: 'result' as const, label: tr('investments.sinceBuy') },
  ];
  private readonly url = urlState({ view: 'list', kind: '', order: '-value', color: 'session' });
  protected readonly view = computed(() => (this.url().view === 'map' ? 'map' : 'list'));
  protected readonly color = computed(() => (this.url().color === 'result' ? 'result' : 'session'));
  protected readonly sort = new Sort('-value', {
    get: () => this.url().order,
    set: (order) => this.go({ order }),
  });
  protected readonly kind = computed(() => this.url().kind);

  private readonly mixes = get<Mix>(() => {
    this.store.version();
    return {
      url: 'investments/mix',
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  private readonly mix = latest(this.mixes);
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
      (d, h) => (h.priceSource === 'market' && h.priceDate > d ? h.priceDate : d),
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
