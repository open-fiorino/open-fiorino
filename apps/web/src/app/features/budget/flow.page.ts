import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  sumOf,
  SortHead,
  Sort,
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
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Where the money came from and where it went, then a year of incomes and expenses side by side. */
@Component({
  selector: 'app-flow-page',
  imports: [TranslocoPipe, BarChart, Card, Empty, Legend, MoneyPipe, Sankey, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      @if (b.income > 0 || b.expenses > 0) {
        <ui-card [heading]="title()" [lead]="lead()">
          <ui-sankey
            [label]="'budget.flowOfMonth' | transloco: { month: longMonth(b.month) }"
            [sources]="sides().sources"
            [uses]="sides().uses"
          />
        </ui-card>
      } @else {
        <ui-card
          ><ui-empty
            small
            icon="receipt"
            [heading]="'budget.noTransactions' | transloco: { month: longMonth(b.month) }"
        /></ui-card>
      }
      <ui-card [heading]="'budget.monthByMonth' | transloco">
        <ui-bar-chart
          [label]="'budget.last12Months' | transloco"
          [valueName]="'common.spendingInline' | transloco"
          [previousName]="'common.incomeInline' | transloco"
          [bars]="bars()"
          [height]="240"
        />
        <ui-legend
          [items]="[
            { kind: 'muted', label: ('common.income' | transloco) },
            { kind: 'bar', label: ('common.spending' | transloco) },
          ]"
        />
        <ui-table class="compact">
          <table>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="month" down>{{ 'common.month' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="income">
                  {{ 'common.income' | transloco }}
                </th>
                <th scope="col" class="right" [uiSort]="sort" key="expenses">
                  {{ 'common.spending' | transloco }}
                </th>
                <th scope="col" class="right" [uiSort]="sort" key="saved">
                  {{ 'common.saved' | transloco }}
                </th>
              </tr>
            </thead>
            <tbody>
              @for (f of sort.rows(months()); track f.month) {
                <tr>
                  <th scope="row" class="lead">
                    {{ longMonth(f.month) }}
                    <span class="sub phone-only">{{
                      'budget.monthFigures'
                        | transloco: { income: (f.income | money: 'sign'), expenses: (f.expenses | money) }
                    }}</span>
                  </th>
                  <td class="right" [attr.data-label]="'common.income' | transloco">
                    {{ f.income | money }}
                  </td>
                  <td class="right" [attr.data-label]="'common.spending' | transloco">
                    {{ f.expenses | money }}
                  </td>
                  <td class="right key nowrap">
                    <strong [class.up]="f.saved! > 0" [class.down]="f.saved! < 0">{{
                      f.saved | money: 'sign'
                    }}</strong>
                  </td>
                </tr>
              }
            </tbody>
            @if (months().length > 1) {
              <tfoot>
                <tr>
                  <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                  <td class="right" [attr.data-label]="'common.income' | transloco">
                    {{ sums().income | money: '' }}
                  </td>
                  <td class="right" [attr.data-label]="'common.spending' | transloco">
                    {{ sums().expenses | money: '' }}
                  </td>
                  <td class="right key nowrap">{{ sums().saved | money: 'sign' }}</td>
                </tr>
              </tfoot>
            }
          </table>
        </ui-table>
      </ui-card>
    }
  `,
})
export class FlowPage {
  protected readonly sort = new Sort('-month');
  protected readonly store = inject(BudgetStore);
  protected readonly longMonth = longMonth;
  protected readonly sides = computed(() => flowSides(this.store.b()!));
  protected readonly title = computed(() => {
    const { saved } = this.store.b()!;
    const amount = money(Math.abs(saved), { digits: 0 });
    return saved < 0 ? tr('budget.overspent', { amount }) : tr('budget.savedAmount', { amount });
  });
  protected readonly lead = computed(() => {
    const b = this.store.b()!;
    return b.income > 0 && b.saved > 0
      ? tr('budget.shareOfIncome', { saved: percent(b.saved / b.income, { digits: 0 }) })
      : '';
  });
  protected readonly bars = computed<Bar[]>(() =>
    this.store.b()!.flow.map((f) => ({
      label: shortMonth(f.month),
      name: longMonth(f.month),
      value: f.expenses,
      previous: f.income,
    })),
  );
  protected readonly sums = computed(() => ({
    income: sumOf(this.months(), (f) => f.income),
    expenses: sumOf(this.months(), (f) => f.expenses),
    saved: sumOf(this.months(), (f) => f.saved),
  }));
  protected readonly months = computed(() =>
    this.store
      .b()!
      .flow.filter((f) => f.income !== null)
      .reverse(),
  );
}
