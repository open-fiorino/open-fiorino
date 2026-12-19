import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Button,
  Card,
  dayOfMonth,
  Details,
  Empty,
  Legend,
  money,
  MoneyPipe,
  plural,
  Stat,
  Stats,
  TimeChart,
} from '../../ui';
import { EventList } from './event-list';
import { lowest } from './model';
import { BillsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const BIG = 5;

/** How the money on the accounts will go: with the known payments, and with everyday spending too. */
@Component({
  selector: 'app-bills-balance',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    Details,
    Empty,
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
      @if (biggest().length) {
        <ui-card [heading]="'bills.biggestChanges' | transloco">
          <app-event-list [events]="biggest()" [dated]="true" />
        </ui-card>
      }
    } @else {
      <ui-card>
        <ui-empty
          small
          icon="chart"
          [heading]="'bills.balanceUnknown' | transloco"
          [text]="'bills.balanceUnknownText' | transloco"
        >
          <a uiButton="secondary" routerLink="/transactions/accounts">{{
            'bills.seeAccounts' | transloco
          }}</a>
        </ui-empty>
      </ui-card>
    }
  `,
})
export class BalancePage {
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
  protected readonly biggest = computed(() =>
    [...(this.store.data()?.events ?? [])]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, BIG)
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
}
