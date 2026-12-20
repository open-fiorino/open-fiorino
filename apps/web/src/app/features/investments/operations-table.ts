import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SortHead, Sort, DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import { type Operation, type OperationTotals, operationIcon, operationName, SOURCE_NAMES } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** Operations on the accounts; a click anywhere in a row opens its close look in the side panel. */
@Component({
  selector: 'app-operations-table',
  imports: [TranslocoPipe, DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact clickable">
      <table>
        <thead>
          <tr>
            <th scope="col" [uiSort]="sort()" key="name">{{ 'investments.operation' | transloco }}</th>
            <th scope="col" [uiSort]="sort()" key="time" down>{{ 'common.date' | transloco }}</th>
            @if (!brief()) {
              <th scope="col" class="right extra narrow" [uiSort]="sort()" key="quantity">
                {{ 'investments.quantityShort' | transloco }}
              </th>
              <th scope="col" class="right extra narrow" [uiSort]="sort()" key="price">
                {{ 'investments.price' | transloco }}
              </th>
              <th scope="col" class="extra wide" [uiSort]="sort()" key="account">
                {{ 'investments.account' | transloco }}
              </th>
            }
            <th scope="col" class="right" [uiSort]="sort()" key="amount">
              {{ 'common.amount' | transloco }}
            </th>
            <th scope="col" class="right" [uiSort]="sort()" key="result">
              {{ 'investments.result' | transloco }}
            </th>
            <th scope="col" class="right" [uiSort]="sort()" key="pct">
              {{ 'investments.resultPercent' | transloco }}
            </th>
          </tr>
        </thead>
        <tbody>
          @for (o of sorted(); track o.id) {
            <tr>
              <th scope="row" class="lead">
                <span class="what">
                  <span [class]="'mark ' + (o.redemption ? '' : o.type)"
                    ><ui-icon [name]="icon(o)" [size]="16"
                  /></span>
                  <span>
                    <button type="button" class="open" (click)="store.openOperation(o.id)">
                      {{ name(o) }}{{ o.name ? ': ' + o.name : '' }}
                    </button>
                    @if (o.source !== 'file') {
                      <ui-pill>{{ sources[o.source] }}</ui-pill>
                    }
                    <span class="sub hide-phone">{{ o.symbol ?? o.comment }}</span>
                    <span class="sub phone-only"
                      >{{ o.time | day
                      }}{{
                        o.quantity === null
                          ? ''
                          : ('investments.sharesPart' | transloco: { quantity: (o.quantity | qty) })
                      }}</span
                    >
                  </span>
                </span>
              </th>
              <td [attr.data-label]="'common.date' | transloco" class="nowrap">{{ o.time | day }}</td>
              @if (!brief()) {
                <td class="right extra narrow" [attr.data-label]="'investments.quantityShort' | transloco">
                  {{ o.quantity | qty }}
                </td>
                <td class="right extra narrow" [attr.data-label]="'investments.price' | transloco">
                  {{ o.shown.price === null ? '–' : (o.shown.price | money: '' : o.shown.priceCurrency) }}
                </td>
                <td class="extra wide">{{ o.account }}</td>
              }
              <td class="right key nowrap">
                <strong>{{ o.shown.amount | money: 'sign' : o.shown.currency }}</strong>
                @if (o.outcome; as made) {
                  <span class="sub phone-only" [class.up]="made.result > 0" [class.down]="made.result < 0">{{
                    'investments.resultInline' | transloco: { pct: (made.pct | pct: 'sign') }
                  }}</span>
                }
              </td>
              @let r = o.outcome;
              <td class="right nowrap" [class.up]="r && r.result > 0" [class.down]="r && r.result < 0">
                {{ r ? (r.result | money: 'sign' : r.currency) : '' }}
              </td>
              <td class="right nowrap" [class.up]="r && r.result > 0" [class.down]="r && r.result < 0">
                {{ r ? (r.pct | pct: 'sign') : '' }}
              </td>
            </tr>
          }
        </tbody>
        @if (totals(); as t) {
          <tfoot>
            <tr>
              <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
              <td></td>
              @if (!brief()) {
                <td class="extra narrow"></td>
                <td class="extra narrow"></td>
                <td class="extra wide"></td>
              }
              <td class="right key nowrap">{{ t.amount | money: 'sign' : t.currency }}</td>
              <td class="right nowrap">{{ t.result | money: 'sign' : t.currency }}</td>
              <td></td>
            </tr>
          </tfoot>
        }
      </table>
    </ui-table>
  `,
  styles: `
    .what {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .mark {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: var(--round);
      background: var(--sunk);
      color: var(--text);
    }
    .mark.buy {
      background: var(--buy-soft);
      color: var(--buy);
    }
    ui-pill {
      margin-left: 6px;
    }
    .mark.sell {
      background: var(--sell-soft);
      color: var(--sell);
    }
  `,
})
export class OperationsTable {
  protected readonly store = inject(InvestmentsStore);
  readonly rows = input.required<Operation[]>();
  readonly totals = input<OperationTotals | null>(null);
  /** Order of the whole list, kept by the page that reads it; without it the rows given are sorted here. */
  readonly listSort = input<Sort | null>(null);
  private readonly own = new Sort();
  protected readonly sort = computed(() => this.listSort() ?? this.own);
  protected readonly sorted = computed(() =>
    this.listSort()
      ? this.rows()
      : this.own.rows(this.rows(), {
          price: (o) => o.shown.price,
          amount: (o) => o.shown.amount,
          result: (o) => o.outcome?.result,
          pct: (o) => o.outcome?.pct,
        }),
  );
  /** Without the columns a short list can do without. */
  readonly brief = input(false);
  protected readonly name = operationName;
  protected readonly icon = operationIcon;
  protected readonly sources = SOURCE_NAMES;
}
