import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  type Bar,
  BarChart,
  Card,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  percent,
  Segmented,
  SHORT_MONTHS,
  Skeleton,
  Table,
} from '../../ui';
import { AssetList, type AssetLine } from './asset-list';
import { byMonth, byYear, type Holding, type Period, type Series } from './model';
import { PeriodsList } from './periods-list';
import { SalesCard } from './sales-card';
import { InvestmentsStore } from './store';

const ROWS = 5;

/** What came of it all: month by month, year by year, the best and the worst, and every finished sale. */
@Component({
  selector: 'app-results-page',
  imports: [AssetList, BarChart, Card, MoneyPipe, Notice, PeriodsList, SalesCard, Segmented, Skeleton, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (series.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (s(); as s) {
      <ui-card
        [heading]="'Miesiąc po miesiącu ' + year()"
        [lead]="monthsLead()"
        data-testid="months"
        [wash]="true"
      >
        @if (yearOptions().length > 1) {
          <ui-segmented
            uiCardActions
            label="Rok"
            [options]="yearOptions()"
            [value]="year()"
            (valueChange)="url.set({ rok: $event })"
          />
        }
        <ui-bar-chart
          [label]="'Zysk lub strata w miesiącach ' + year()"
          [bars]="months()"
          [height]="240"
          [format]="signed"
        />
      </ui-card>

      <div class="pair">
        @if (best().length) {
          <ui-card heading="Najwięcej zarobiły" lead="Razem ze sprzedażą i dywidendami.">
            <app-asset-list [lines]="best()" />
          </ui-card>
        }
        @if (worst().length) {
          <ui-card heading="Najwięcej straciły" lead="Razem ze sprzedażą i dywidendami.">
            <app-asset-list [lines]="worst()" />
          </ui-card>
        }
      </div>

      <app-sales-card [account]="store.account()" [accountType]="store.type()" [version]="store.version()" />

      <ui-card heading="Rok po roku">
        <ui-table class="compact">
          <table>
            <thead>
              <tr>
                <th scope="col">Rok</th>
                <th scope="col" class="right">Zysk lub strata w roku</th>
                <th scope="col" class="right">Wynik od początku</th>
                <th scope="col" class="right">Wartość na koniec</th>
                <th scope="col" class="right">Koszt posiadanych akcji</th>
              </tr>
            </thead>
            <tbody>
              @for (y of years(); track y.year) {
                <tr>
                  <th scope="row" class="lead">
                    {{ y.year
                    }}<span class="sub phone-only"
                      >wartość na koniec {{ y.value | money: '' : s.currency }}</span
                    >
                  </th>
                  <td class="right key">
                    <strong [class.up]="y.change > 0" [class.down]="y.change < 0">{{
                      y.change | money: 'sign' : s.currency
                    }}</strong>
                  </td>
                  <td class="right" data-label="Wynik od początku">
                    {{ y.profit | money: 'sign' : s.currency }}
                  </td>
                  <td class="right" data-label="Wartość na koniec">{{ y.value | money: '' : s.currency }}</td>
                  <td class="right" data-label="Koszt posiadanych akcji">
                    {{ y.cost | money: '' : s.currency }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      </ui-card>

      @if (s.periods.total.length) {
        <ui-card
          heading="Okresy na plusie i na minusie"
          lead="Wahania krótsze niż 5 dni giełdowych dołączamy do sąsiedniego okresu."
        >
          <app-periods-list [periods]="s.periods.total" [currency]="s.currency" (show)="show($event)" />
        </ui-card>
      }
    } @else if (!series.error()) {
      <ui-card><ui-skeleton [block]="320" /></ui-card>
    }
  `,
  styles: `
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
      gap: var(--gap);
    }
    .pair:empty {
      display: none;
    }
  `,
})
export class ResultsPage {
  protected readonly store = inject(InvestmentsStore);
  private readonly router = inject(Router);
  protected readonly errorText = errorText;
  protected readonly signed = (x: number) =>
    money(x, { digits: 0, sign: true, currency: this.s()?.currency });

  protected readonly series = get<Series>(() => {
    this.store.version();
    return {
      url: 'investments/series',
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  protected readonly s = latest(this.series);
  protected readonly years = computed(() => {
    const s = this.s();
    return s ? byYear(s, 'total') : [];
  });

  protected readonly url = urlState({ rok: '' });
  protected readonly yearOptions = computed(() =>
    this.years()
      .map((y) => ({ value: y.year, label: y.year }))
      .reverse(),
  );
  protected readonly year = computed(
    () => this.years().find((y) => y.year === this.url().rok)?.year ?? this.years()[0]?.year ?? '',
  );
  protected readonly months = computed<Bar[]>(() => {
    const s = this.s();
    if (!s) return [];
    return byMonth(s, 'total', this.year()).map((value, i) => ({
      label: SHORT_MONTHS[i]!,
      name: longMonth(`${this.year()}-${String(i + 1).padStart(2, '0')}`),
      value,
      tone: (value ?? 0) < 0 ? 'down' : 'up',
    }));
  });
  protected readonly monthsLead = computed(() => {
    const y = this.years().find((r) => r.year === this.year());
    return y ? `Razem ${this.signed(y.change)}` : '';
  });

  private readonly ranked = computed(() =>
    [...(this.store.p()?.holdings ?? [])].sort((a, b) => b.total - a.total),
  );
  protected readonly best = computed(() =>
    this.ranked()
      .filter((h) => h.total > 0)
      .slice(0, ROWS)
      .map(line),
  );
  protected readonly worst = computed(() =>
    this.ranked()
      .filter((h) => h.total < 0)
      .slice(-ROWS)
      .reverse()
      .map(line),
  );

  /** The stretch up close on the chart of the overview. */
  protected show(p: Period) {
    void this.router.navigate(['/inwestycje'], {
      queryParams: { ...this.store.scope(), od: p.from, do: p.to },
    });
  }
}

const line = (h: Holding): AssetLine => ({
  id: h.instrumentId,
  name: h.name,
  note: h.quantity > 0 ? `${percent(h.share)} portfela` : 'sprzedane',
  value: money(h.shown.total, { sign: true, currency: h.shown.currency }),
  change: '',
  tone: h.total,
});
