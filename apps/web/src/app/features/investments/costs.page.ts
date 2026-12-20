import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { errorText, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { urlState } from '../../core/url-state';
import {
  type Bar,
  BarChart,
  Card,
  Details,
  Empty,
  Legend,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  percent,
  PercentPipe,
  Segmented,
  shortMonths,
  Skeleton,
  Sort,
  SortHead,
  Stat,
  Stats,
  sumOf,
  Table,
} from '../../ui';
import type { CostLine, Costs } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** What the brokers took: commissions and other fees over time, by account and by security. */
@Component({
  selector: 'app-costs-page',
  imports: [
    TranslocoPipe,
    BarChart,
    Card,
    Details,
    Empty,
    Legend,
    MoneyPipe,
    Notice,
    PercentPipe,
    Segmented,
    Skeleton,
    SortHead,
    Stat,
    Stats,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (data(); as c) {
      @if (c.years.length) {
        <ui-card [heading]="title()" [lead]="lead()">
          @if (c.years.length > 1) {
            <ui-segmented
              uiCardActions
              [label]="'common.year' | transloco"
              [options]="years()"
              [value]="url().year"
              (valueChange)="url.set({ year: $event })"
            />
          }
          <ui-stats>
            <ui-stat
              [label]="'investments.commissions' | transloco"
              [note]="'investments.fromTrades' | transloco: { trades: c.trades }"
              >{{ c.commission | money: '' : c.currency }}</ui-stat
            >
            <ui-stat [label]="'investments.otherFees' | transloco">{{
              c.other | money: '' : c.currency
            }}</ui-stat>
            @if (c.interest) {
              <ui-stat [label]="'investments.interestPaid' | transloco">{{
                c.interest | money: '' : c.currency
              }}</ui-stat>
            }
            <ui-stat
              [label]="'investments.taxWithheld' | transloco"
              [note]="'investments.taxNotCost' | transloco"
              >{{ c.tax | money: '' : c.currency }}</ui-stat
            >
          </ui-stats>
          <ui-bar-chart
            [label]="'investments.costsChart' | transloco"
            [bars]="bars()"
            [height]="180"
            [format]="format"
            [emptyText]="'investments.noCostsYet' | transloco"
          />
          <ui-legend [items]="legend" />
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>{{ 'investments.costsExplained' | transloco }}</p>
            <p>{{ 'investments.costsNotIncluded' | transloco }}</p>
          </ui-details>
        </ui-card>

        @if (c.accounts.length > 1) {
          <ui-card [heading]="'investments.costsByAccount' | transloco">
            <ui-table class="compact">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="accountSort" key="name">{{ 'common.account' | transloco }}</th>
                    <th scope="col" class="right" [uiSort]="accountSort" key="trades">
                      {{ 'investments.tradesShort' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="accountSort" key="turnover">
                      {{ 'investments.turnover' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="accountSort" key="share">
                      {{ 'investments.ofTurnover' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="accountSort" key="cost">
                      {{ 'investments.costsWord' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of accountSort.rows(c.accounts); track a.id) {
                    <tr>
                      <th scope="row" class="lead">
                        {{ a.name }}
                        <span class="sub phone-only">{{ line(a.turnover, a.share) }}</span>
                      </th>
                      <td class="right">{{ a.trades }}</td>
                      <td class="right nowrap">{{ a.turnover | money: '' : c.currency }}</td>
                      <td class="right">{{ a.share === null ? '–' : (a.share | pct: '' : 2) }}</td>
                      <td class="right key nowrap">
                        <strong>{{ a.cost | money: '' : c.currency }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                    <td class="right">{{ sumOf(c.accounts, trades) }}</td>
                    <td class="right nowrap">{{ sumOf(c.accounts, turnover) | money: '' : c.currency }}</td>
                    <td></td>
                    <td class="right key nowrap">{{ sumOf(c.accounts, cost) | money: '' : c.currency }}</td>
                  </tr>
                </tfoot>
              </table>
            </ui-table>
          </ui-card>
        }

        @if (c.instruments.length) {
          <ui-card [heading]="'investments.costsByAsset' | transloco">
            <ui-table class="compact">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="assetSort" key="name">{{ 'investments.asset' | transloco }}</th>
                    <th scope="col" class="right" [uiSort]="assetSort" key="trades">
                      {{ 'investments.tradesShort' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="assetSort" key="turnover">
                      {{ 'investments.turnover' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="assetSort" key="share">
                      {{ 'investments.ofTurnover' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="assetSort" key="cost">
                      {{ 'investments.costsWord' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of assetSort.rows(c.instruments); track i.id) {
                    <tr>
                      <th scope="row" class="lead">
                        {{ i.name }}
                        <span class="sub hide-phone">{{ i.symbol }}</span>
                        <span class="sub phone-only">{{ line(i.turnover, i.share) }}</span>
                      </th>
                      <td class="right">{{ i.trades }}</td>
                      <td class="right nowrap">{{ i.turnover | money: '' : c.currency }}</td>
                      <td class="right">{{ i.share === null ? '–' : (i.share | pct: '' : 2) }}</td>
                      <td class="right key nowrap">
                        <strong>{{ i.cost | money: '' : c.currency }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                    <td class="right">{{ sumOf(c.instruments, trades) }}</td>
                    <td class="right nowrap">
                      {{ sumOf(c.instruments, turnover) | money: '' : c.currency }}
                    </td>
                    <td></td>
                    <td class="right key nowrap">
                      {{ sumOf(c.instruments, cost) | money: '' : c.currency }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </ui-table>
          </ui-card>
        }
      } @else {
        <ui-card>
          <ui-empty
            small
            scene="noCosts"
            [heading]="'investments.noCosts' | transloco"
            [text]="'investments.noCostsText' | transloco"
          />
        </ui-card>
      }
    } @else if (costs.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else {
      <ui-card><ui-skeleton [block]="260" /></ui-card>
    }
  `,
})
export class CostsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly errorText = errorText;
  protected readonly url = urlState({ year: '' });
  protected readonly accountSort = new Sort('-cost');
  protected readonly assetSort = new Sort('-cost');
  protected readonly legend = [
    { kind: 'bar' as const, label: tr('investments.commissions') },
    { kind: 'soft' as const, label: tr('investments.otherFees') },
  ];

  protected readonly costs = get<Costs>(() => {
    this.store.version();
    return {
      url: 'investments/costs',
      query: {
        account: this.store.account(),
        type: this.store.type(),
        money: this.store.money(),
        year: this.url().year || null,
      },
    };
  });
  protected readonly data = latest(this.costs);

  protected readonly format = (x: number) => money(x, { currency: this.data()?.currency });
  protected readonly years = computed(() => [
    ...[...(this.data()?.years ?? [])].reverse().map((y) => ({ value: String(y), label: String(y) })),
    { value: '', label: tr('common.all') },
  ]);
  protected readonly title = computed(() => {
    const c = this.data();
    return c ? tr('investments.costsTitle', { cost: this.format(c.cost) }) : '';
  });
  protected readonly lead = computed(() => {
    const c = this.data();
    if (!c) return '';
    return c.share === null
      ? tr('investments.costsWithoutTrades')
      : tr('investments.costsLead', {
          share: percent(c.share, { digits: 2 }),
          turnover: this.format(c.turnover),
        });
  });
  protected readonly bars = computed<Bar[]>(() =>
    (this.data()?.bars ?? []).map((b) => {
      const month = b.key.length > 4;
      return {
        label: month ? shortMonths()[Number(b.key.slice(5)) - 1]! : b.key,
        name: month ? longMonth(b.key) : b.key,
        value: b.commission + b.other,
        stack: [
          { name: tr('investments.commissionsWord'), value: b.commission, tone: 'ink' as const },
          { name: tr('investments.otherFeesWord'), value: b.other, tone: 'soft' as const },
        ],
      };
    }),
  );

  protected readonly sumOf = sumOf;
  protected readonly trades = (l: CostLine) => l.trades;
  protected readonly turnover = (l: CostLine) => l.turnover;
  protected readonly cost = (l: CostLine) => l.cost;

  protected line(turnover: number, share: number | null) {
    return share === null
      ? ''
      : tr('investments.costLine', { share: percent(share, { digits: 2 }), turnover: this.format(turnover) });
  }
}
