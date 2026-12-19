import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { get, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Card,
  day,
  Field,
  type MapItem,
  money,
  MoneyPipe,
  Segmented,
  Stat,
  Stats,
  Treemap,
  UiInput,
} from '../../ui';
import { HoldingsTable } from './holdings-table';
import { type AssetClass, CLASS_NAMES, type Holding, type Mix, ticker } from './model';
import { InvestmentsStore } from './store';

const SORTS: { value: string; label: string; by: (a: Holding, b: Holding) => number }[] = [
  { value: 'wartosc', label: 'Wartość', by: (a, b) => b.value - a.value },
  { value: 'sesja', label: 'Ostatnia sesja', by: (a, b) => (b.shown.dayPct ?? -9) - (a.shown.dayPct ?? -9) },
  { value: 'wynik', label: 'Zysk lub strata', by: (a, b) => b.profit - a.profit },
  {
    value: 'procent',
    label: 'Zysk w procentach',
    by: (a, b) => (b.shown.profitPct ?? -9) - (a.shown.profitPct ?? -9),
  },
  { value: 'nazwa', label: 'Nazwa', by: (a, b) => a.name.localeCompare(b.name, 'pl') },
];

/** Everything owned now, as a list or as a map of sizes and changes, with the free cash. */
@Component({
  selector: 'app-assets-page',
  imports: [Card, Field, FormsModule, HoldingsTable, MoneyPipe, Segmented, Stat, Stats, Treemap, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-card [tint]="true">
      <ui-stats>
        <ui-stat label="Razem" [note]="count()">{{ total() | money: '' : store.unit() }}</ui-stat>
        @for (c of classes(); track c.key) {
          <ui-stat [label]="c.label" [note]="c.note">{{ c.value | money: '' : store.unit() }}</ui-stat>
        }
      </ui-stats>
    </ui-card>

    <ui-card heading="Co jest w portfelu" [lead]="priced()">
      <ui-segmented
        uiCardActions
        label="Widok"
        [options]="views"
        [value]="view()"
        (valueChange)="go({ widok: $event })"
      />
      <div class="controls">
        @if (filters().length > 2) {
          <ui-segmented
            label="Rodzaj"
            [options]="filters()"
            [value]="kind()"
            (valueChange)="go({ rodzaj: $event })"
          />
        }
        @if (view() === 'lista') {
          <ui-field label="Kolejność">
            <select uiInput [ngModel]="sort().value" (ngModelChange)="go({ kolejnosc: $event })">
              @for (s of sorts; track s.value) {
                <option [value]="s.value">{{ s.label }}</option>
              }
            </select>
          </ui-field>
        } @else {
          <ui-segmented
            label="Kolor"
            [options]="colors"
            [value]="color()"
            (valueChange)="go({ kolor: $event })"
          />
        }
      </div>
      @if (view() === 'lista') {
        <app-holdings-table [holdings]="shown()" (fix)="store.fixing.set($event)" />
      } @else {
        <ui-treemap
          label="Mapa portfela"
          [items]="map()"
          [full]="color() === 'sesja' ? 0.03 : 0.3"
          [query]="store.scope()"
        />
        <p class="meta">
          Im większe pole, tym więcej warta pozycja. Zielone zyskały, czerwone straciły; im mocniejszy kolor,
          tym większa zmiana.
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
    .controls ui-field {
      flex: 0 1 240px;
    }
    @media (max-width: 760px) {
      .controls ui-field {
        flex: 1 1 100%;
      }
    }
  `,
})
export class AssetsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly sorts = SORTS;
  protected readonly views = [
    { value: 'lista' as const, label: 'Lista' },
    { value: 'mapa' as const, label: 'Mapa' },
  ];
  protected readonly colors = [
    { value: 'sesja' as const, label: 'Ostatnia sesja' },
    { value: 'wynik' as const, label: 'Od zakupu' },
  ];
  private readonly url = urlState({ widok: 'lista', rodzaj: '', kolejnosc: 'wartosc', kolor: 'sesja' });
  protected readonly view = computed(() => (this.url().widok === 'mapa' ? 'mapa' : 'lista'));
  protected readonly color = computed(() => (this.url().kolor === 'wynik' ? 'wynik' : 'sesja'));
  protected readonly sort = computed(() => SORTS.find((s) => s.value === this.url().kolejnosc) ?? SORTS[0]!);
  protected readonly kind = computed(() => this.url().rodzaj);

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
  protected readonly count = computed(() => `${this.held().length} w portfelu`);
  protected readonly priced = computed(() => {
    const last = this.held().reduce(
      (d, h) => (h.priceSource === 'market' && h.priceDate > d ? h.priceDate : d),
      '',
    );
    return last ? `Ceny z ${day(last)}` : '';
  });
  protected readonly classes = computed(() =>
    (this.mix()?.classes ?? [])
      .filter((c) => c.value > 0)
      .map((c) => ({
        key: c.key,
        label: c.key === 'cash' ? 'Wolna gotówka' : CLASS_NAMES[c.key],
        value: c.value,
        note: `${Math.round(c.share * 100)}% całości`,
      })),
  );
  protected readonly filters = computed(() => [
    { value: '', label: 'Wszystkie' },
    ...(['stock', 'fund', 'bond'] as const)
      .filter((k) => [...this.classOf().values()].includes(k))
      .map((k) => ({ value: k as string, label: CLASS_NAMES[k] })),
  ]);
  /** Sold ones go along: the table keeps them behind a button. */
  protected readonly shown = computed(() => {
    const kind = this.kind();
    return (this.store.p()?.holdings ?? [])
      .filter((h) => !kind || this.classOf().get(h.instrumentId) === kind)
      .sort(this.sort().by);
  });
  protected readonly map = computed<MapItem[]>(() =>
    this.shown()
      .filter((h) => h.value > 0)
      .map((h) => ({
        id: h.instrumentId,
        label: ticker(h.symbol),
        name: `${h.name}, ${money(h.value, { digits: 0, currency: this.store.unit() })}`,
        value: h.value,
        change: this.color() === 'sesja' ? h.shown.dayPct : h.shown.profitPct,
        path: `/inwestycje/aktywa/${h.instrumentId}`,
      })),
  );

  protected go(change: Partial<ReturnType<typeof this.url>>) {
    this.url.update((u) => ({ ...u, ...change }));
  }
}
