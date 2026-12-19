import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DayPipe, money, MoneyPipe, QuantityPipe, shortDay, Table } from '../../ui';
import type { Rate, Sale } from './model';

/** Every sale with the purchases FIFO took it from and the NBP rates used. */
@Component({
  selector: 'app-sales-table',
  imports: [DayPipe, MoneyPipe, QuantityPipe, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table>
      <table>
        <thead>
          <tr>
            <th scope="col">Sprzedaż</th>
            <th scope="col">Z zakupów</th>
            <th scope="col" class="right">Ilość</th>
            <th scope="col" class="right">Przychód</th>
            <th scope="col" class="right">Koszt</th>
            <th scope="col" class="right">Wynik</th>
          </tr>
        </thead>
        <tbody>
          @for (s of sales(); track s.id) {
            <tr>
              <td class="lead">
                <span class="nowrap">{{ s.date | day }}</span>
                <strong class="name">{{ s.name || s.symbol }} ({{ s.symbol }})</strong>
                <span class="meta">{{ s.account }}{{ rateText(s.amount, s.currency, s.rate) }}</span>
              </td>
              <td data-label="Z zakupów">
                <div>
                  @for (b of s.bought; track $index) {
                    <span class="meta lot"
                      >{{ b.date | day }}: {{ b.quantity | qty }} szt. za
                      {{ abs(b.amount) | money: '' : b.currency
                      }}{{ rateText(b.amount, b.currency, b.rate, true) }}</span
                    >
                  }
                  @if (s.fees) {
                    <span class="meta lot">prowizje {{ s.fees | money }}</span>
                  }
                </div>
              </td>
              <td class="right num nowrap" data-label="Ilość">{{ s.quantity | qty }}</td>
              <td class="right num nowrap" data-label="Przychód">{{ s.revenue | money }}</td>
              <td class="right num nowrap" data-label="Koszt">{{ s.cost | money }}</td>
              <td
                class="right num nowrap"
                data-label="Wynik"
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
            <th scope="row" colspan="3">Razem, jak w polach formularza</th>
            <td class="right num nowrap" data-label="Przychód" data-sum="revenue">{{ revenue() | money }}</td>
            <td class="right num nowrap" data-label="Koszt" data-sum="cost">{{ cost() | money }}</td>
            <td class="right num nowrap" data-label="Wynik">{{ revenue() - cost() | money: 'sign' }}</td>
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
  readonly sales = input.required<Sale[]>();
  readonly revenue = input.required<number>();
  readonly cost = input.required<number>();
  protected readonly abs = Math.abs;

  protected rateText(amount: number, currency: string, rate: Rate | null, short = false) {
    if (!rate) return '';
    const r = rate.rate.toLocaleString('pl-PL', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
    const at = shortDay(rate.date);
    return short
      ? `, kurs ${r} z ${at}`
      : `, ${money(Math.abs(amount), { currency })} po kursie NBP ${r} z ${at}`;
  }
}
