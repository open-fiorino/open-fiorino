import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { errorText, get, getPage, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  type Bar,
  BarChart,
  Card,
  DayPipe,
  Details,
  Empty,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  Pagination,
  Segmented,
  shortMonths,
  Skeleton,
  Stat,
  Table,
  Stats,
} from '../../ui';
import type { Dividend, DividendYear } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** Dividends of one year month by month, then every payout with the tax taken from it. */
@Component({
  selector: 'app-dividends-card',
  imports: [
    TranslocoPipe,
    Stats,
    BarChart,
    Card,
    DayPipe,
    Details,
    Empty,
    MoneyPipe,
    Notice,
    Pagination,
    Segmented,
    Skeleton,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summary(); as y) {
      @if (y.years.length) {
        <ui-card
          [heading]="'investments.dividendsOf' | transloco: { year: y.year }"
          [lead]="'investments.dividendsLead' | transloco"
        >
          @if (y.years.length > 1) {
            <ui-segmented
              uiCardActions
              [label]="'common.year' | transloco"
              [options]="years()"
              [value]="y.year"
              (valueChange)="url.set({ year: '' + $event })"
            />
          }
          <ui-stats>
            <ui-stat [label]="'investments.beforeTax' | transloco">{{
              y.gross | money: '' : y.currency
            }}</ui-stat>
            <ui-stat [label]="'investments.taxWithheld' | transloco">{{
              y.tax | money: '' : y.currency
            }}</ui-stat>
            <ui-stat [label]="'investments.toAccount' | transloco">{{
              y.net | money: '' : y.currency
            }}</ui-stat>
          </ui-stats>
          <ui-bar-chart
            [label]="'investments.dividendsChart' | transloco: { year: y.year }"
            [bars]="bars()"
            [height]="180"
            [format]="whole"
          />
          @if (list.error(); as e) {
            <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
          }
          @if (rows(); as r) {
            <h3>{{ 'investments.allPayouts' | transloco: { total: r.total } }}</h3>
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{{ 'investments.company' | transloco }}</th>
                    <th scope="col">{{ 'common.date' | transloco }}</th>
                    <th scope="col" class="right">{{ 'investments.beforeTax' | transloco }}</th>
                    <th scope="col" class="right">{{ 'investments.withheld' | transloco }}</th>
                    <th scope="col" class="right">{{ 'investments.taxRate' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of r.items; track d.id) {
                    <tr>
                      <th scope="row" class="lead">
                        <button type="button" class="open" (click)="store.openOperation(d.id)">
                          {{ d.name }}
                        </button>
                        <span class="sub">{{ d.symbol }} · {{ d.account }}</span>
                        <span class="sub phone-only">{{
                          'investments.payoutLine'
                            | transloco
                              : { date: (d.date | day), tax: (d.tax | money: '' : d.currency), rate: rate(d) }
                        }}</span>
                      </th>
                      <td [attr.data-label]="'common.date' | transloco" class="nowrap hide-phone">
                        {{ d.date | day }}
                      </td>
                      <td class="right key nowrap">
                        <strong>{{ d.gross | money: '' : d.currency }}</strong>
                      </td>
                      <td class="right nowrap" [attr.data-label]="'investments.withheld' | transloco">
                        {{ d.tax | money: '' : d.currency }}
                      </td>
                      <td class="right" [attr.data-label]="'investments.taxRate' | transloco">
                        {{ rate(d) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
            <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
          } @else {
            <ui-skeleton [block]="120" />
          }
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>
              {{ 'investments.dividendsExplained' | transloco }}
            </p>
          </ui-details>
        </ui-card>
      } @else {
        <ui-card>
          <ui-empty
            icon="jar"
            [heading]="'investments.noDividends' | transloco"
            [text]="'investments.noDividendsText' | transloco"
          />
        </ui-card>
      }
    } @else if (year.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
  `,
  styles: `
    h3 {
      margin: 8px 0 0;
      font-size: var(--type-base);
    }
  `,
})
export class DividendsCard {
  protected readonly store = inject(InvestmentsStore);
  readonly account = input<number | null>(null);
  readonly accountType = input<string | null>(null);
  /** Reads again when it changes. */
  readonly version = input(0);
  protected readonly errorText = errorText;
  protected readonly size = 10;
  protected readonly url = urlState({ year: '' });
  protected readonly whole = (x: number) => money(x, { digits: 0, currency: this.summary()?.currency });

  protected readonly year = get<DividendYear>(() => {
    this.version();
    return {
      url: 'investments/dividends/year',
      query: {
        account: this.account(),
        type: this.accountType(),
        money: this.store.money(),
        year: this.url().year || null,
      },
    };
  });
  protected readonly summary = latest(this.year);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.summary()?.year, this.account(), this.accountType()],
    computation: () => 1,
  });
  protected readonly list = getPage<Dividend>(() => {
    this.version();
    const y = this.summary()?.year;
    return y
      ? {
          url: 'investments/dividends',
          query: {
            account: this.account(),
            accountType: this.accountType(),
            money: this.store.money(),
            from: `${y}-01-01`,
            to: `${y}-12-31`,
            page: this.page(),
            pageSize: this.size,
          },
        }
      : undefined;
  });
  protected readonly rows = latest(this.list);

  protected readonly years = computed(() =>
    [...(this.summary()?.years ?? [])].reverse().map((y) => ({ value: y, label: String(y) })),
  );
  protected readonly bars = computed<Bar[]>(() => {
    const y = this.summary();
    if (!y) return [];
    return y.months.map((m, i) => ({
      label: shortMonths()[i],
      name: longMonth(`${y.year}-${String(i + 1).padStart(2, '0')}`),
      value: m.gross,
    }));
  });

  protected rate(d: Dividend) {
    if (!d.gross) return '—';
    return `${Math.round((d.tax / d.gross) * 1000) / 10}%`.replace('.', ',');
  }
}
