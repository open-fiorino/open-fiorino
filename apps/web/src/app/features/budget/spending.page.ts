import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  SortHead,
  Sort,
  Card,
  daysIn,
  Donut,
  Empty,
  Icon,
  longMonth,
  money,
  MoneyPipe,
  percent,
  plural,
  Table,
} from '../../ui';
import { categoryIcon } from '../transactions/category-icon';
import { type CategoryRow, top } from './model';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Where the money went: categories against their usual amount, then shops. Each row opens its transactions. */
@Component({
  selector: 'app-spending-page',
  imports: [TranslocoPipe, Card, Donut, Empty, Icon, MoneyPipe, RouterLink, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      @if (b.expenses > 0) {
        <ui-card [heading]="'budget.categories' | transloco" [lead]="lead()">
          <div class="parts">
            <ui-donut [slices]="slices()">
              <strong>{{ whole(b.expenses) }}</strong>
              <span class="meta">{{ 'budget.total' | transloco }}</span>
            </ui-donut>
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="categorySort" key="name">
                      {{ 'common.category' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="categorySort" key="amount">
                      {{ 'common.spent' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="categorySort" key="amount">
                      {{ 'budget.share' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="categorySort" key="usual">
                      {{ 'budget.usual' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="categorySort" key="over">
                      {{ 'budget.difference' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of categorySort.rows(b.categories, { over: over }); track c.id) {
                    <tr>
                      <th scope="row" class="lead">
                        <a class="open" routerLink="/transactions" [queryParams]="link(c)"
                          ><ui-icon class="kind" [name]="icon(c.name)" [size]="20" />{{ c.name }}</a
                        >
                      </th>
                      <td class="right key nowrap">
                        <strong>{{ c.amount | money }}</strong>
                        @if (c.usual !== null) {
                          <span class="sub phone-only">{{
                            'budget.usualNote' | transloco: { usual: whole(c.usual) }
                          }}</span>
                        }
                      </td>
                      <td class="right nowrap" [attr.data-label]="'budget.share' | transloco">
                        {{ part(c, b.expenses) }}
                      </td>
                      <td class="right nowrap" [attr.data-label]="'budget.usual' | transloco">
                        {{ c.usual | money }}
                      </td>
                      <td class="right nowrap" [attr.data-label]="'budget.difference' | transloco">
                        {{ difference(c) }}
                      </td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                    <td class="right key nowrap">{{ b.expenses | money: '' }}</td>
                    <td></td>
                    <td></td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </ui-table>
          </div>
        </ui-card>
        @if (b.payees.length) {
          <ui-card [heading]="'budget.whereMost' | transloco" [lead]="'budget.whereMostLead' | transloco">
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="payeeSort" key="name">{{ 'budget.payee' | transloco }}</th>
                    <th scope="col" class="right" [uiSort]="payeeSort" key="count">
                      {{ 'common.transactions' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="payeeSort" key="amount">
                      {{ 'budget.totalLabel' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of payeeSort.rows(b.payees); track p.name) {
                    <tr>
                      <th scope="row" class="lead">
                        <a
                          class="open"
                          routerLink="/transactions"
                          [queryParams]="{ q: p.name, from: from(), to: to() }"
                          >{{ p.name }}</a
                        >
                        <span class="sub phone-only">{{ times(p.count) }}</span>
                      </th>
                      <td class="right" [attr.data-label]="'common.transactions' | transloco">
                        {{ p.count }}
                      </td>
                      <td class="right key nowrap">
                        <strong>{{ p.amount | money }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          </ui-card>
        }
      } @else {
        <ui-card
          ><ui-empty
            small
            scene="noSpending"
            [heading]="'budget.noSpending' | transloco: { month: longMonth(b.month) }"
        /></ui-card>
      }
    }
  `,
  styles: `
    .parts {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: center;
      gap: 24px 40px;
    }
    .parts ui-table {
      flex: 1 1 420px;
    }
    .parts strong {
      font-size: inherit;
    }
    .kind {
      margin-right: 10px;
      color: var(--accent);
      vertical-align: -4px;
    }
    ui-donut strong {
      font-size: var(--type-l);
    }
    @media (max-width: 760px) {
      .parts ui-table {
        flex-basis: 100%;
      }
    }
  `,
})
export class SpendingPage {
  protected readonly categorySort = new Sort('-amount');
  protected readonly payeeSort = new Sort('-amount');
  protected readonly store = inject(BudgetStore);
  protected readonly icon = categoryIcon;
  protected readonly longMonth = longMonth;
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly times = (n: number) => plural(n, 'common.transactionCount');
  protected readonly from = computed(() => `${this.store.b()!.month}-01`);
  protected readonly to = computed(() => {
    const m = this.store.b()!.month;
    return `${m}-${daysIn(m)}`;
  });
  protected readonly slices = computed(() => {
    const b = this.store.b()!;
    return top(b.categories, 3).map((c) => ({ name: c.name, share: c.value / b.expenses }));
  });
  /** The change worth a sentence: the category that grew the most against its usual. */
  protected readonly lead = computed(() => {
    const grown = this.store
      .b()!
      .categories.filter((c) => c.usual)
      .sort((a, b) => b.amount - b.usual! - (a.amount - a.usual!))[0];
    if (!grown || grown.amount - grown.usual! < 1) return '';
    return tr('budget.grewMost', { name: grown.name, amount: this.whole(grown.amount - grown.usual!) });
  });

  protected part(c: CategoryRow, all: number) {
    const share = c.amount / all;
    return share > 0 && share < 0.01 ? tr('budget.belowOne') : percent(share, { digits: 0 });
  }
  protected readonly over = (c: CategoryRow) => (c.usual === null ? null : c.amount - c.usual);
  protected difference(c: CategoryRow) {
    if (c.usual === null) return '–';
    const share = c.usual > 0 ? ` (${percent(c.amount / c.usual - 1, { sign: true, digits: 0 })})` : '';
    return money(c.amount - c.usual, { sign: true, digits: 0 }) + share;
  }
  protected link(c: CategoryRow) {
    return { category: c.id ?? 'none', kind: 'expense', from: this.from(), to: this.to() };
  }
}
