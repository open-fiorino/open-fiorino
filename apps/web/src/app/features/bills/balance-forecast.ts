import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Card,
  dayOfMonth,
  Details,
  Legend,
  money,
  MoneyPipe,
  plural,
  Stat,
  Stats,
  TimeChart,
} from '../../ui';
import { lowest } from './model';
import { BillsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** How the money on the accounts will go in the days of the calendar: with the known payments, and with everyday spending too. */
@Component({
  selector: 'app-balance-forecast',
  imports: [TranslocoPipe, Card, Details, Legend, MoneyPipe, RouterLink, Stat, Stats, TimeChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (b(); as b) {
      <ui-card [heading]="title()" [lead]="lead()">
        <ui-time-chart
          [label]="'bills.forecast30' | transloco"
          [name]="'bills.balance' | transloco"
          [dates]="dates()"
          [values]="likely()"
          [compare]="planned()"
          [compareName]="'bills.regularOnly' | transloco"
          [format]="whole"
          [neutral]="true"
          [height]="280"
        />
        <ui-legend
          [items]="[
            { kind: 'line', label: ('bills.withEveryday' | transloco) },
            { kind: 'dash', label: ('bills.onlyRegular' | transloco) },
          ]"
        />
        <ui-stats class="ruled">
          <ui-stat [label]="'bills.inAccountsToday' | transloco">{{ b.start | money }}</ui-stat>
          <ui-stat [label]="'common.regularPayments' | transloco">{{
            -store.data()!.totals.upcoming.amount | money: 'sign'
          }}</ui-stat>
          <ui-stat [label]="'bills.knownIncome' | transloco">{{
            store.data()!.totals.incoming | money: 'sign'
          }}</ui-stat>
          <ui-stat
            [label]="'bills.everydaySpending' | transloco"
            [note]="'bills.perDay' | transloco: { everyday: whole(b.everyday) }"
            >{{ -30 * b.everyday | money: 'sign' }}</ui-stat
          >
        </ui-stats>
        @if (b.skipped) {
          <p class="meta">
            {{ 'bills.accountsWithoutBalance' | transloco: { skipped: accounts(b.skipped) } }}
            <a routerLink="/transactions/accounts">{{ 'bills.accounts' | transloco }}</a>.
          </p>
        }
        <ui-details [label]="'common.howWeCount' | transloco">
          <p>
            {{ 'bills.forecastExplained' | transloco }}
          </p>
        </ui-details>
      </ui-card>
    } @else {
      <p class="unknown">
        {{ 'bills.balanceUnknown' | transloco }}
        <a routerLink="/transactions/accounts">{{ 'bills.setBalance' | transloco }}</a>
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .unknown {
      margin: 0;
    }
  `,
})
export class BalanceForecast {
  protected readonly store = inject(BillsStore);
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly accounts = (n: number) => plural(n, 'bills.accountCount');
  protected readonly b = computed(() => this.store.data()?.balance);
  protected readonly dates = computed(() => this.b()!.days.map((d) => d.date));
  protected readonly likely = computed(() => this.b()!.days.map((d) => d.likely));
  protected readonly planned = computed(() => this.b()!.days.map((d) => d.planned));
  protected readonly title = computed(() => {
    const low = lowest(this.b()!);
    return low.likely < 0
      ? tr('bills.mayRunShort', { likely: this.whole(-low.likely) })
      : tr('bills.leastLeft', { likely: this.whole(low.likely) });
  });
  protected readonly lead = computed(() => {
    const low = lowest(this.b()!);
    return tr('bills.lowestOn', { date: dayOfMonth(low.date) });
  });
}
