import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Sort,
  type Bar,
  BarChart,
  Card,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  percent,
  ShareButton,
  shortMonths,
  Skeleton,
  SortHead,
  Table,
  YearPick,
} from '../../ui';
import { FallsCard } from './falls-card';
import { AssetList, type AssetLine } from './asset-list';
import { byMonth, byYear, type Holding, type Period, type Series } from './model';
import { PeriodsList } from './periods-list';
import { SalesCard } from './sales-card';
import { ShareYear } from './share-results';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const ROWS = 5;

/** What came of it all: month by month, year by year, the best and the worst; the second view has every finished sale. */
@Component({
  selector: 'app-results-page',
  imports: [
    SortHead,
    TranslocoPipe,
    AssetList,
    BarChart,
    Card,
    FallsCard,
    MoneyPipe,
    Notice,
    PeriodsList,
    SalesCard,
    ShareButton,
    ShareYear,
    Skeleton,
    Table,
    YearPick,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (url().view === 'sold') {
      <app-sales-card />
    } @else if (series.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else if (s(); as s) {
      <ui-card
        class="wide-title"
        [heading]="
          all()
            ? ('investments.yearByYear' | transloco)
            : ('investments.monthByMonthOf' | transloco: { year: year() })
        "
        [lead]="chartLead()"
        data-testid="months"
      >
        <ui-year-pick
          uiCardActions
          [options]="yearOptions()"
          [value]="all() ? ALL : year()"
          (valueChange)="pickYear($event)"
        />
        @if (!all() && year()) {
          <ui-share-button
            uiCardActions
            [label]="'investments.shareYear' | transloco: { year: year() }"
            (pressed)="sharing.set(true)"
          />
        }
        <ui-bar-chart
          [label]="
            all()
              ? ('investments.gainInYears' | transloco)
              : ('investments.gainInMonths' | transloco: { year: year() })
          "
          [bars]="all() ? yearBars() : months()"
          [height]="240"
          [format]="signed"
        />
        @if (all()) {
          <ui-table class="compact">
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="sort" key="year">{{ 'common.year' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="change">
                    {{ 'investments.gainInYear' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="profit">
                    {{ 'investments.resultSinceStart' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="value">
                    {{ 'investments.valueAtEnd' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="cost">
                    {{ 'investments.costOfHeldShares' | transloco }}
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (y of sort.rows(years()); track y.year) {
                  <tr>
                    <th scope="row" class="lead">
                      {{ y.year
                      }}<span class="sub phone-only">{{
                        'investments.valueAtEndOf' | transloco: { value: (y.value | money: '' : s.currency) }
                      }}</span>
                    </th>
                    <td class="right key">
                      <strong [class.up]="y.change > 0" [class.down]="y.change < 0">{{
                        y.change | money: 'sign' : s.currency
                      }}</strong>
                    </td>
                    <td class="right" [attr.data-label]="'investments.resultSinceStart' | transloco">
                      {{ y.profit | money: 'sign' : s.currency }}
                    </td>
                    <td class="right" [attr.data-label]="'investments.valueAtEnd' | transloco">
                      {{ y.value | money: '' : s.currency }}
                    </td>
                    <td class="right" [attr.data-label]="'investments.costOfHeldShares' | transloco">
                      {{ y.cost | money: '' : s.currency }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
        }
      </ui-card>

      @if (year()) {
        <app-share-year [(open)]="sharing" [year]="year()" />
      }

      <app-falls-card [series]="s" />

      <div class="pair">
        @if (best().length) {
          <ui-card
            [heading]="'investments.earnedMost' | transloco"
            [lead]="'investments.withSalesAndDividends' | transloco"
          >
            <app-asset-list [lines]="best()" />
          </ui-card>
        }
        @if (worst().length) {
          <ui-card
            [heading]="'investments.lostMost' | transloco"
            [lead]="'investments.withSalesAndDividends' | transloco"
          >
            <app-asset-list [lines]="worst()" />
          </ui-card>
        }
      </div>

      @if (s.periods.total.length) {
        <ui-card [heading]="'investments.streaks' | transloco">
          <app-periods-list [periods]="s.periods.total" [currency]="s.currency" (show)="show($event)" />
        </ui-card>
      }
    } @else {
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
  protected readonly sort = new Sort('-year');
  protected readonly store = inject(InvestmentsStore);
  private readonly router = inject(Router);
  protected readonly errorText = errorText;
  protected readonly sharing = signal(false);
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

  protected readonly url = urlState({ year: '', view: '' });
  protected pickYear(year: string) {
    this.url.update((u) => ({ ...u, year }));
  }
  /** Every year beside the others, instead of the months of one. */
  protected readonly ALL = 'all';
  protected readonly all = computed(() => this.url().year === this.ALL && this.years().length > 1);
  protected readonly yearOptions = computed(() => {
    const years = this.years()
      .map((y) => ({ value: y.year, label: y.year }))
      .reverse();
    return years.length > 1 ? [{ value: this.ALL, label: tr('investments.years') }, ...years] : years;
  });
  protected readonly yearBars = computed<Bar[]>(() =>
    this.years()
      .map((y): Bar => ({ label: y.year, name: y.year, value: y.change, tone: y.change < 0 ? 'down' : 'up' }))
      .reverse(),
  );
  protected readonly year = computed(
    () => this.years().find((y) => y.year === this.url().year)?.year ?? this.years()[0]?.year ?? '',
  );
  protected readonly months = computed<Bar[]>(() => {
    const s = this.s();
    if (!s) return [];
    return byMonth(s, 'total', this.year()).map((value, i) => ({
      label: shortMonths()[i]!,
      name: longMonth(`${this.year()}-${String(i + 1).padStart(2, '0')}`),
      value,
      tone: (value ?? 0) < 0 ? 'down' : 'up',
    }));
  });
  protected readonly chartLead = computed(() => {
    if (this.all()) return '';
    const y = this.years().find((r) => r.year === this.year());
    return y ? tr('investments.togetherSigned', { change: this.signed(y.change) }) : '';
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
    void this.router.navigate(['/investments'], {
      queryParams: { ...this.store.scope(), from: p.from, to: p.to },
    });
  }
}

const line = (h: Holding): AssetLine => ({
  id: h.instrumentId,
  name: h.name,
  note:
    h.quantity > 0
      ? tr('investments.shareOfPortfolio', { share: percent(h.share) })
      : tr('investments.soldWord'),
  value: money(h.shown.total, { sign: true, currency: h.shown.currency }),
  change: '',
  tone: h.total,
});
