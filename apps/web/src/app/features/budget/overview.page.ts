import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { get } from '../../core/api';
import { Features } from '../../core/features';
import { thisMonth } from '../../core/today';
import {
  Button,
  Card,
  type CompareRow,
  CompareBars,
  Details,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  percent,
  plural,
  Stat,
  Stats,
  TimeChart,
} from '../../ui';
import { EventList } from '../bills/event-list';
import type { Overview } from '../bills/model';
import { againstPrevious, before, inMonth, spendingLines, top } from './model';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** The month in one look: the pace of spending, what is left over and what is still to be paid. */
@Component({
  selector: 'app-budget-overview',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    CompareBars,
    Details,
    EventList,
    Legend,
    MoneyPipe,
    RouterLink,
    Stat,
    Stats,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      <ui-card [heading]="title()" [lead]="lead()">
        <ui-time-chart
          [label]="'budget.spendingByDay' | transloco: { month: longMonth(b.month) }"
          [name]="'budget.spentInline' | transloco"
          [neutral]="true"
          [dates]="lines().dates"
          [values]="lines().values"
          [compare]="lines().previous"
          [compareName]="monthBefore()"
          [forecastFrom]="lines().ahead ? b.day : null"
          [format]="whole"
          [height]="260"
        />
        <ui-legend [items]="legend()" />
        <ui-stats class="ruled">
          <ui-stat [label]="'common.income' | transloco">{{ b.income | money }}</ui-stat>
          <ui-stat
            [label]="'common.spending' | transloco"
            [note]="b.usual === null ? '' : ('budget.usualAmount' | transloco: { usual: whole(b.usual) })"
            >{{ b.expenses | money }}</ui-stat
          >
          <ui-stat
            [label]="'common.saved' | transloco"
            [note]="savedShare()"
            [tone]="b.saved < 0 ? 'down' : 'up'"
            >{{ b.saved | money: 'sign' }}</ui-stat
          >
          @if (b.cushion !== null) {
            <ui-stat
              [label]="'budget.cushion' | transloco"
              [note]="'budget.inAccounts' | transloco: { balance: whole(b.balance!) }"
              >{{ cushion() }}</ui-stat
            >
          }
        </ui-stats>
        <ui-details [label]="'common.howWeCount' | transloco">
          <p>
            {{ 'budget.averageExplained' | transloco }}
          </p>
          <p>
            {{ 'budget.cushionExplained' | transloco }}
          </p>
        </ui-details>
      </ui-card>

      <div class="pair">
        @if (categories().length) {
          <ui-card [heading]="'budget.whereItWent' | transloco">
            <a uiCardActions uiButton="link" routerLink="/budget/spending" [queryParams]="store.scope()">{{
              'budget.allSpending' | transloco
            }}</a>
            <ui-compare-bars
              [label]="'budget.topCategories' | transloco"
              [previousName]="'budget.usualInline' | transloco"
              [rows]="categories()"
            />
          </ui-card>
        }
        @if (coming(); as c) {
          <ui-card [heading]="'budget.upcomingPayments' | transloco" [lead]="c.text">
            <a uiCardActions uiButton="link" routerLink="/bills">{{ 'common.calendar' | transloco }}</a>
            <app-event-list [events]="c.events" [dated]="true" />
          </ui-card>
        }
      </div>
    }
  `,
  styles: `
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
      gap: var(--gap);
      align-items: start;
    }
    .pair:empty {
      display: none;
    }
  `,
})
export class BudgetOverviewPage {
  protected readonly store = inject(BudgetStore);
  private readonly features = inject(Features);
  protected readonly longMonth = longMonth;
  protected readonly whole = (x: number) => money(x, { digits: 0 });

  protected readonly lines = computed(() => spendingLines(this.store.b()!));
  protected readonly monthBefore = computed(() => longMonth(before(this.store.b()!.month)));
  protected readonly title = computed(() => {
    const b = this.store.b()!;
    return tr('budget.spentIn', { expenses: this.whole(b.expenses), month: inMonth(b.month) });
  });
  protected readonly lead = computed(() => {
    const b = this.store.b()!;
    const diff = againstPrevious(b);
    if (diff === null) return '';
    const day = b.month === thisMonth() ? tr('budget.atThisPoint') : '';
    if (Math.abs(diff) < 1) return tr('budget.sameAs', { month: inMonth(before(b.month)), day });
    return tr('budget.comparedWith', {
      diff: this.whole(Math.abs(diff)),
      word: diff > 0 ? tr('budget.more') : tr('budget.less'),
      month: inMonth(before(b.month)),
      day,
    });
  });
  protected readonly legend = computed<LegendItem[]>(() => {
    const l = this.lines();
    return [
      { kind: 'line', label: tr('common.spent') },
      ...(l.ahead ? [{ kind: 'dotted' as const, label: tr('budget.usualPace') }] : []),
      ...(l.previous ? [{ kind: 'dash' as const, label: this.monthBefore() }] : []),
    ];
  });
  protected readonly savedShare = computed(() => {
    const b = this.store.b()!;
    return b.income > 0
      ? tr('budget.shareOfIncome', { saved: percent(b.saved / b.income, { digits: 0 }) })
      : '';
  });
  protected readonly cushion = computed(() => {
    const n = this.store.b()!.cushion!;
    return Number.isInteger(n)
      ? plural(n, 'common.monthCount')
      : tr('budget.monthFraction', { replace: String(n).replace('.', ',') });
  });
  protected readonly categories = computed<CompareRow[]>(() => {
    const b = this.store.b()!;
    const usual = new Map(b.categories.map((c) => [c.name, c.usual]));
    return top(b.categories, 5).map((c) => ({ ...c, previous: usual.get(c.name) ?? null }));
  });

  private readonly bills = get<Overview>(() =>
    this.features.on('loans') && this.store.month() === thisMonth() ? { url: 'bills' } : undefined,
  );
  protected readonly coming = computed(() => {
    const d = this.bills.hasValue() ? this.bills.value() : undefined;
    const events = d?.events.filter((e) => e.kind !== 'income') ?? [];
    if (!d || !events.length) return null;
    return {
      events: events.slice(0, 5),
      text: tr('budget.leavesIn30Days', { amount: this.whole(d.totals.upcoming.amount) }),
    };
  });
}
