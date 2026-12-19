import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { errorText, get } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Sort,
  Card,
  DayPipe,
  Details,
  MoneyPipe,
  Notice,
  Pagination,
  PercentPipe,
  QuantityPipe,
  Segmented,
  Stat,
  SortHead,
  Table,
  Stats,
} from '../../ui';
import type { Sales } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Finished sales with their result, also of shares bought again later. */
@Component({
  selector: 'app-sales-card',
  imports: [
    SortHead,
    TranslocoPipe,
    Stats,
    Card,
    DayPipe,
    Details,
    MoneyPipe,
    Notice,
    Pagination,
    PercentPipe,
    QuantityPipe,
    Segmented,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sales(); as s) {
      @if (s.years.length) {
        <ui-card
          [heading]="'investments.sold' | transloco"
          [lead]="'investments.salesLead' | transloco"
          data-testid="sales"
        >
          @if (s.years.length > 1) {
            <ui-segmented
              uiCardActions
              [label]="'investments.saleYear' | transloco"
              [options]="years()"
              [value]="url().sold"
              (valueChange)="url.set({ sold: $event })"
            />
          }
          <ui-stats>
            <ui-stat
              [label]="'investments.result' | transloco"
              [tone]="s.totals.result < 0 ? 'down' : s.totals.result > 0 ? 'up' : 'none'"
              >{{ s.totals.result | money: 'sign' : s.totals.currency }}</ui-stat
            >
            <ui-stat [label]="'investments.soldFor' | transloco">{{
              s.totals.amount | money: '' : s.totals.currency
            }}</ui-stat>
            <ui-stat [label]="'investments.costWas' | transloco">{{
              s.totals.cost | money: '' : s.totals.currency
            }}</ui-stat>
          </ui-stats>
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="sort" key="name">{{ 'investments.asset' | transloco }}</th>
                  <th scope="col" class="extra" [uiSort]="sort" key="boughtFrom" down>
                    {{ 'investments.bought' | transloco }}
                  </th>
                  <th scope="col" [uiSort]="sort" key="date" down>{{ 'investments.sold' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="quantity">
                    {{ 'investments.quantityShort' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="cost">
                    {{ 'investments.cost' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="amount">
                    {{ 'investments.soldFor' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="result">
                    {{ 'investments.gain' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="resultPct">
                    {{ 'investments.gainPercent' | transloco }}
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (x of shown(); track x.id) {
                  <tr>
                    <th scope="row" class="lead">
                      <button type="button" class="open" (click)="store.openOperation(x.id)">
                        {{ x.name }}
                      </button>
                      <span class="sub">{{ x.symbol }} · {{ x.account }}</span>
                      <span class="sub phone-only">{{
                        'investments.saleLine'
                          | transloco
                            : {
                                date: (x.date | day),
                                quantity: (x.quantity | qty),
                                amount: (x.amount | money: '' : x.currency),
                              }
                      }}</span>
                    </th>
                    <td class="nowrap extra">
                      {{ x.boughtFrom === x.boughtTo ? '' : ('investments.since' | transloco)
                      }}{{ x.boughtFrom | day }}
                    </td>
                    <td [attr.data-label]="'investments.sold' | transloco" class="nowrap">
                      {{ x.date | day }}
                    </td>
                    <td class="right" [attr.data-label]="'investments.quantityShort' | transloco">
                      {{ x.quantity | qty }}
                    </td>
                    <td class="right nowrap" [attr.data-label]="'investments.cost' | transloco">
                      {{ x.cost | money: '' : x.currency }}
                    </td>
                    <td class="right nowrap" [attr.data-label]="'investments.soldFor' | transloco">
                      {{ x.amount | money: '' : x.currency }}
                    </td>
                    <td class="right key nowrap" [class.up]="x.result > 0" [class.down]="x.result < 0">
                      <strong>{{ x.result | money: 'sign' : x.currency }}</strong>
                    </td>
                    <td
                      class="right nowrap"
                      [attr.data-label]="'investments.gainPercent' | transloco"
                      [class.up]="x.result > 0"
                      [class.down]="x.result < 0"
                    >
                      {{ x.resultPct | pct: 'sign' }}
                    </td>
                  </tr>
                }
              </tbody>
              @if (s.items.length > 1) {
                <tfoot>
                  <tr>
                    <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                    <td class="extra"></td>
                    <td></td>
                    <td></td>
                    <td class="right nowrap" [attr.data-label]="'investments.cost' | transloco">
                      {{ s.totals.cost | money: '' : s.totals.currency }}
                    </td>
                    <td class="right nowrap" [attr.data-label]="'investments.soldFor' | transloco">
                      {{ s.totals.amount | money: '' : s.totals.currency }}
                    </td>
                    <td class="right key nowrap">
                      {{ s.totals.result | money: 'sign' : s.totals.currency }}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              }
            </table>
          </ui-table>
          <ui-pagination [(page)]="page" [total]="s.items.length" [pageSize]="size" />
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>
              {{ 'investments.salesFifo' | transloco }}
            </p>
          </ui-details>
        </ui-card>
      }
    } @else if (list.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
  `,
  styles: ``,
})
export class SalesCard {
  protected readonly sort = new Sort('-date');
  protected readonly store = inject(InvestmentsStore);
  readonly account = input<number | null>(null);
  readonly accountType = input<string | null>(null);
  /** Reads again when it changes. */
  readonly version = input(0);
  protected readonly errorText = errorText;
  protected readonly size = 10;
  protected readonly url = urlState({ sold: '' });

  protected readonly list = get<Sales>(() => {
    this.version();
    return {
      url: 'investments/sales',
      query: {
        account: this.account(),
        type: this.accountType(),
        money: this.store.money(),
        year: this.url().sold || null,
      },
    };
  });
  protected readonly sales = linkedSignal<Sales | undefined, Sales | undefined>({
    source: () => (this.list.hasValue() ? this.list.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  protected readonly years = computed(() => [
    ...(this.sales()?.years ?? []).map((y) => ({ value: String(y), label: String(y) })).reverse(),
    { value: '', label: tr('common.all') },
  ]);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.url().sold, this.account(), this.accountType(), this.sort.order()],
    computation: () => 1,
  });
  protected readonly shown = computed(() =>
    this.sort.rows(this.sales()?.items ?? []).slice((this.page() - 1) * this.size, this.page() * this.size),
  );
}
