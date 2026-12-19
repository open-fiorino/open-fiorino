import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  type Bar,
  BarChart,
  Card,
  Empty,
  Legend,
  longMonth,
  money,
  MoneyPipe,
  percent,
  Sankey,
  shortMonth,
  Table,
} from '../../ui';
import { flowSides } from './model';
import { BudgetStore } from './store';

/** Where the money came from and where it went, then a year of incomes and expenses side by side. */
@Component({
  selector: 'app-flow-page',
  imports: [BarChart, Card, Empty, Legend, MoneyPipe, Sankey, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      @if (b.income > 0 || b.expenses > 0) {
        <ui-card [heading]="title()" [lead]="lead()" [wash]="true">
          <ui-sankey
            [label]="'Skąd przyszły i na co poszły pieniądze, ' + longMonth(b.month)"
            [sources]="sides().sources"
            [uses]="sides().uses"
          />
        </ui-card>
      } @else {
        <ui-card><ui-empty icon="receipt" [heading]="'Brak transakcji: ' + longMonth(b.month)" /></ui-card>
      }
      <ui-card heading="Miesiąc po miesiącu">
        <ui-bar-chart
          label="Wpływy i wydatki w ostatnich 12 miesiącach"
          valueName="wydatki"
          previousName="wpływy"
          [bars]="bars()"
          [height]="240"
        />
        <ui-legend
          [items]="[
            { kind: 'muted', label: 'Wpływy' },
            { kind: 'bar', label: 'Wydatki' },
          ]"
        />
        <ui-table class="compact">
          <table>
            <thead>
              <tr>
                <th scope="col">Miesiąc</th>
                <th scope="col" class="right">Wpływy</th>
                <th scope="col" class="right">Wydatki</th>
                <th scope="col" class="right">Odłożone</th>
              </tr>
            </thead>
            <tbody>
              @for (f of months(); track f.month) {
                <tr>
                  <th scope="row" class="lead">
                    {{ longMonth(f.month) }}
                    <span class="sub phone-only"
                      >{{ f.income | money: 'sign' }}, wydatki {{ f.expenses | money }}</span
                    >
                  </th>
                  <td class="right" data-label="Wpływy">{{ f.income | money }}</td>
                  <td class="right" data-label="Wydatki">{{ f.expenses | money }}</td>
                  <td class="right key nowrap">
                    <strong [class.up]="f.saved! > 0" [class.down]="f.saved! < 0">{{
                      f.saved | money: 'sign'
                    }}</strong>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      </ui-card>
    }
  `,
})
export class FlowPage {
  protected readonly store = inject(BudgetStore);
  protected readonly longMonth = longMonth;
  protected readonly sides = computed(() => flowSides(this.store.b()!));
  protected readonly title = computed(() => {
    const { saved } = this.store.b()!;
    const amount = money(Math.abs(saved), { digits: 0 });
    return saved < 0 ? `${amount} więcej wydane niż zarobione` : `${amount} odłożone`;
  });
  protected readonly lead = computed(() => {
    const b = this.store.b()!;
    return b.income > 0 && b.saved > 0 ? `${percent(b.saved / b.income, { digits: 0 })} wpływów` : '';
  });
  protected readonly bars = computed<Bar[]>(() =>
    this.store.b()!.flow.map((f) => ({
      label: shortMonth(f.month),
      name: longMonth(f.month),
      value: f.expenses,
      previous: f.income,
    })),
  );
  protected readonly months = computed(() =>
    this.store
      .b()!
      .flow.filter((f) => f.income !== null)
      .reverse(),
  );
}
