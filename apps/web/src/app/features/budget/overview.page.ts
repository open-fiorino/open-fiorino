import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { get } from '../../core/api';
import { Features } from '../../core/features';
import { thisMonth } from '../../core/today';
import {
  BigNumber,
  type BigNumberPill,
  Button,
  Card,
  Details,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  percent,
  plural,
  Sankey,
  Stat,
  Stats,
  TimeChart,
} from '../../ui';
import { EventList } from '../bills/event-list';
import type { Overview } from '../bills/model';
import { againstPrevious, before, flowSides, inMonth, spendingLines } from './model';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { locale, tr } from '../../core/i18n';

/** The month in one look: the pace of spending, where the money came from and went, and what is still to be paid. */
@Component({
  selector: 'app-budget-overview',
  imports: [
    TranslocoPipe,
    BigNumber,
    Button,
    Card,
    Details,
    EventList,
    Legend,
    MoneyPipe,
    RouterLink,
    Sankey,
    Stat,
    Stats,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      <ui-card>
        <ui-big-number
          [label]="'budget.spentInMonth' | transloco: { month: inMonth(b.month) }"
          [amount]="whole(b.expenses)"
          [pill]="pill()"
          [note]="b.usual === null ? '' : ('budget.usualAmount' | transloco: { usual: whole(b.usual) })"
          [corner]="true"
        />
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

      @if (b.income > 0 || b.expenses > 0) {
        <ui-card [heading]="flowTitle()">
          @if (features.on('reports')) {
            <a
              uiCardActions
              uiButton="link"
              routerLink="/reports"
              [queryParams]="{ view: 'flow', range: '12m' }"
              >{{ 'budget.monthByMonth' | transloco }}</a
            >
          }
          <ui-sankey
            [label]="'budget.flowOfMonth' | transloco: { month: longMonth(b.month) }"
            [sources]="sides().sources"
            [uses]="sides().uses"
          />
        </ui-card>
      }
      @if (coming(); as c) {
        <ui-card [heading]="'budget.upcomingPayments' | transloco" [lead]="c.text">
          <a uiCardActions uiButton="link" routerLink="/bills">{{ 'common.calendar' | transloco }}</a>
          <app-event-list [events]="c.events" [dated]="true" />
        </ui-card>
      }
    }
  `,
})
export class BudgetOverviewPage {
  protected readonly store = inject(BudgetStore);
  protected readonly features = inject(Features);
  protected readonly longMonth = longMonth;
  protected readonly whole = (x: number) => money(x, { digits: 0 });

  protected readonly lines = computed(() => spendingLines(this.store.b()!));
  protected readonly monthBefore = computed(() => longMonth(before(this.store.b()!.month)));
  protected readonly inMonth = inMonth;
  protected readonly pill = computed<BigNumberPill | null>(() => {
    const b = this.store.b()!;
    const diff = againstPrevious(b);
    if (diff === null) return null;
    const month = inMonth(before(b.month));
    const day = b.month === thisMonth() ? tr('budget.atThisPoint') : '';
    if (Math.abs(diff) < 1) return { kind: 'neutral', label: tr('budget.sameAs', { month, day }) };
    return {
      kind: diff > 0 ? 'err' : 'ok',
      label: tr('budget.comparedWith', {
        diff: this.whole(Math.abs(diff)),
        word: diff > 0 ? tr('budget.more') : tr('budget.less'),
        month,
        day,
      }),
    };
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
      : tr('budget.monthFraction', { replace: n.toLocaleString(locale(), { maximumFractionDigits: 10 }) });
  });
  protected readonly sides = computed(() => flowSides(this.store.b()!));
  protected readonly flowTitle = computed(() => {
    const { saved } = this.store.b()!;
    const amount = this.whole(Math.abs(saved));
    return saved < 0 ? tr('budget.overspent', { amount }) : tr('budget.savedAmount', { amount });
  });

  private readonly bills = get<Overview>(() =>
    this.store.month() === thisMonth() ? { url: 'bills' } : undefined,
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
