import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SortHead, Sort, DayPipe, money, MoneyPipe, QuantityPipe, shortDay, Table } from '../../ui';
import type { Rate, Sale } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Every sale with the purchases FIFO took it from and the NBP rates used. */
@Component({
  selector: 'app-sales-table',
  imports: [TranslocoPipe, DayPipe, MoneyPipe, QuantityPipe, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table>
      <table>
        <thead>
          <tr>
            <th scope="col" [uiSort]="sort" key="date" down>{{ 'tax.sale' | transloco }}</th>
            <th scope="col">{{ 'tax.fromBuys' | transloco }}</th>
            <th scope="col" class="right" [uiSort]="sort" key="quantity">{{ 'tax.quantity' | transloco }}</th>
            <th scope="col" class="right" [uiSort]="sort" key="revenue">{{ 'tax.revenue' | transloco }}</th>
            <th scope="col" class="right" [uiSort]="sort" key="cost">{{ 'tax.cost' | transloco }}</th>
            <th scope="col" class="right" [uiSort]="sort" key="result">{{ 'tax.result' | transloco }}</th>
          </tr>
        </thead>
        <tbody>
          @for (s of sort.rows(sales()); track s.id) {
            <tr>
              <td class="lead">
                <span class="nowrap">{{ s.date | day }}</span>
                <strong class="name">{{ s.name || s.symbol }} ({{ s.symbol }})</strong>
                <span class="meta">{{ s.account }}{{ rateText(s.amount, s.currency, s.rate) }}</span>
              </td>
              <td [attr.data-label]="'tax.fromBuys' | transloco">
                <div>
                  @for (b of s.bought; track $index) {
                    <span class="meta lot">{{
                      'tax.buyLine'
                        | transloco
                          : {
                              date: (b.date | day),
                              quantity: (b.quantity | qty),
                              amount: (abs(b.amount) | money: '' : b.currency),
                              rate: rateText(b.amount, b.currency, b.rate, true),
                            }
                    }}</span>
                  }
                  @if (s.fees) {
                    <span class="meta lot">{{ 'tax.feesOf' | transloco: { fees: (s.fees | money) } }}</span>
                  }
                </div>
              </td>
              <td class="right num nowrap" [attr.data-label]="'tax.quantity' | transloco">
                {{ s.quantity | qty }}
              </td>
              <td class="right num nowrap" [attr.data-label]="'tax.revenue' | transloco">
                {{ s.revenue | money }}
              </td>
              <td class="right num nowrap" [attr.data-label]="'tax.cost' | transloco">
                {{ s.cost | money }}
              </td>
              <td
                class="right num nowrap"
                [attr.data-label]="'tax.result' | transloco"
                [class.up]="s.result > 0"
                [class.down]="s.result < 0"
              >
                {{ s.result | money: 'sign' }}
              </td>
            </tr>
          }
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colspan="3">{{ 'tax.totalAsForm' | transloco }}</th>
            <td class="right num nowrap" [attr.data-label]="'tax.revenue' | transloco" data-sum="revenue">
              {{ revenue() | money }}
            </td>
            <td class="right num nowrap" [attr.data-label]="'tax.cost' | transloco" data-sum="cost">
              {{ cost() | money }}
            </td>
            <td class="right num nowrap" [attr.data-label]="'tax.result' | transloco">
              {{ revenue() - cost() | money: 'sign' }}
            </td>
          </tr>
        </tfoot>
      </table>
    </ui-table>
  `,
  styles: `
    td > span,
    td > strong,
    td > div > span {
      display: block;
    }
    @media (max-width: 760px) {
      tfoot,
      tfoot tr {
        display: block;
        padding-top: 8px;
      }
      tfoot th,
      tfoot td {
        display: flex;
        justify-content: space-between;
        padding: 4px 0;
        border: 0;
      }
      td > div {
        text-align: right;
      }
    }
    .name {
      font-weight: 500;
    }
    tfoot th {
      text-align: left;
    }
  `,
})
export class SalesTable {
  protected readonly sort = new Sort();
  readonly sales = input.required<Sale[]>();
  readonly revenue = input.required<number>();
  readonly cost = input.required<number>();
  protected readonly abs = Math.abs;

  protected rateText(amount: number, currency: string, rate: Rate | null, short = false) {
    if (!rate) return '';
    const r = rate.rate.toLocaleString('pl-PL', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
    const at = shortDay(rate.date);
    return short
      ? tr('tax.rateOn', { rate: r, at })
      : tr('tax.nbpRateOn', { amount: money(Math.abs(amount), { currency }), rate: r, at });
  }
}
