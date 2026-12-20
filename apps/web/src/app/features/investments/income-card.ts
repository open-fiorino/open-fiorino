import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { errorText, get, getPage, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Sort,
  type Bar,
  BarChart,
  Card,
  DayPipe,
  Details,
  Empty,
  Legend,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  Pagination,
  PercentPipe,
  Segmented,
  shortMonths,
  Skeleton,
  Stat,
  SortHead,
  Table,
  Stats,
} from '../../ui';
import type { IncomeYear, Payout, PayoutKind } from './model';
import { InvestmentsStore } from './store';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

/** Passive income of one year: dividends and interest month by month, then every payout with its tax. */
@Component({
  selector: 'app-income-card',
  imports: [
    SortHead,
    TranslocoPipe,
    Stats,
    BarChart,
    Card,
    DayPipe,
    Details,
    Empty,
    Legend,
    MoneyPipe,
    Notice,
    Pagination,
    PercentPipe,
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
          [heading]="'investments.incomeOf' | transloco: { year: y.year }"
          [lead]="'investments.incomeLead' | transloco"
        >
          @if (y.years.length > 1) {
            <ui-segmented
              uiCardActions
              [label]="'common.year' | transloco"
              [options]="years()"
              [value]="y.year"
              (valueChange)="set({ year: '' + $event })"
            />
          }
          <ui-stats>
            <ui-stat
              [label]="'investments.toAccount' | transloco"
              [note]="'investments.beforeTaxNote' | transloco: { gross: (y.gross | money: '' : y.currency) }"
              >{{ y.net | money: '' : y.currency }}</ui-stat
            >
            <ui-stat [label]="'investments.dividends' | transloco">{{
              y.dividend | money: '' : y.currency
            }}</ui-stat>
            <ui-stat [label]="'common.interest' | transloco">{{
              y.interest | money: '' : y.currency
            }}</ui-stat>
            <ui-stat [label]="'investments.taxWithheld' | transloco">{{
              y.tax | money: '' : y.currency
            }}</ui-stat>
          </ui-stats>
          <ui-bar-chart
            [label]="'investments.incomeChart' | transloco: { year: y.year }"
            [bars]="bars()"
            [height]="180"
            [format]="whole"
          />
          <ui-legend [items]="legend" />
          @if (list.error(); as e) {
            <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
          }
          @if (rows(); as r) {
            <div class="row between">
              <h3>{{ 'investments.allPayouts' | transloco: { total: r.total } }}</h3>
              <ui-segmented
                [label]="'common.kind' | transloco"
                [options]="kinds"
                [value]="url().kind"
                (valueChange)="set({ kind: $event })"
              />
            </div>
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="sort" key="name">{{ 'investments.fromWhat' | transloco }}</th>
                    <th scope="col" [uiSort]="sort" key="kind">{{ 'common.kind' | transloco }}</th>
                    <th scope="col" [uiSort]="sort" key="time" down>{{ 'common.date' | transloco }}</th>
                    <th scope="col" class="right" [uiSort]="sort" key="gross">
                      {{ 'investments.beforeTax' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="sort" key="tax">
                      {{ 'investments.withheld' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="sort" key="rate">
                      {{ 'investments.taxRate' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of r.items; track d.id) {
                    <tr>
                      <th scope="row" class="lead">
                        @if (d.id > 0) {
                          <button type="button" class="open" (click)="store.openOperation(d.id)">
                            {{ d.name ?? ('investments.freeCash' | transloco) }}
                          </button>
                        } @else {
                          {{ d.name }}
                        }
                        <span class="sub">{{ d.symbol ? d.symbol + ' · ' : '' }}{{ d.account }}</span>
                        <span class="sub phone-only">{{
                          'investments.payoutLine'
                            | transloco
                              : {
                                  kind: kindName[d.kind],
                                  date: (d.date | day),
                                  tax: (d.tax | money: '' : d.currency),
                                  rate: (d.rate | pct),
                                }
                        }}</span>
                      </th>
                      <td class="hide-phone">{{ kindName[d.kind] }}</td>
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
                        {{ d.rate | pct }}
                      </td>
                    </tr>
                  }
                </tbody>
                @if (r.totals; as t) {
                  <tfoot>
                    <tr>
                      <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                      <td class="hide-phone"></td>
                      <td class="hide-phone"></td>
                      <td class="right key nowrap">{{ t.gross | money: '' : t.currency }}</td>
                      <td class="right nowrap" [attr.data-label]="'investments.withheld' | transloco">
                        {{ t.tax | money: '' : t.currency }}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                }
              </table>
            </ui-table>
            <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
          } @else {
            <ui-skeleton [block]="120" />
          }
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>
              {{ 'investments.incomeExplained' | transloco }}
            </p>
          </ui-details>
        </ui-card>
      } @else {
        <ui-card>
          <ui-empty
            small
            scene="income"
            [heading]="'investments.noIncome' | transloco"
            [text]="'investments.noIncomeText' | transloco"
          />
        </ui-card>
      }
    } @else if (year.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
  `,
  styles: `
    h3 {
      margin: 0;
      font-size: var(--type-base);
    }
  `,
})
export class IncomeCard {
  protected readonly sort = new Sort('-time');
  protected readonly store = inject(InvestmentsStore);
  readonly account = input<number | null>(null);
  readonly accountType = input<string | null>(null);
  /** Reads again when it changes. */
  readonly version = input(0);
  protected readonly errorText = errorText;
  protected readonly size = 10;
  protected readonly url = urlState({ year: '', kind: '' });
  protected readonly kindName: Record<PayoutKind, string> = {
    dividend: tr('investments.dividend'),
    interest: tr('common.interest'),
  };
  protected readonly kinds = [
    { value: '', label: tr('common.all') },
    { value: 'dividend', label: tr('investments.dividends') },
    { value: 'interest', label: tr('common.interest') },
  ];
  protected readonly legend = [
    { kind: 'bar' as const, label: tr('investments.dividends') },
    { kind: 'soft' as const, label: tr('common.interest') },
  ];
  protected readonly whole = (x: number) => money(x, { digits: 0, currency: this.summary()?.currency });

  protected readonly year = get<IncomeYear>(() => {
    this.version();
    return {
      url: 'investments/income/year',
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
    source: () => [
      this.summary()?.year,
      this.account(),
      this.accountType(),
      this.url().kind,
      this.sort.order(),
    ],
    computation: () => 1,
  });
  protected readonly list = getPage<Payout, { currency: string; gross: number; tax: number }>(() => {
    this.version();
    const y = this.summary()?.year;
    return y
      ? {
          url: 'investments/income',
          query: {
            account: this.account(),
            accountType: this.accountType(),
            money: this.store.money(),
            kind: this.url().kind,
            from: `${y}-01-01`,
            to: `${y}-12-31`,
            page: this.page(),
            pageSize: this.size,
            sort: this.sort.order(),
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
      value: m.dividend + m.interest,
      stack: [
        { name: tr('investments.dividendsWord'), value: m.dividend, tone: 'ink' as const },
        { name: tr('investments.interestWord'), value: m.interest, tone: 'soft' as const },
      ],
    }));
  });

  protected set(change: Partial<{ year: string; kind: string }>) {
    this.url.update((u) => ({ ...u, ...change }));
  }
}
