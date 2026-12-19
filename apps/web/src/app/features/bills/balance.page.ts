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

const BIG = 5;

/** How the money on the accounts will go: with the known payments, and with everyday spending too. */
@Component({
  selector: 'app-bills-balance',
  imports: [Button, Card, Details, Empty, EventList, Legend, MoneyPipe, RouterLink, Stat, Stats, TimeChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (b(); as b) {
      <ui-card [heading]="title()" [lead]="lead()" [wash]="true">
        <ui-time-chart
          label="Prognoza salda na 30 dni"
          name="saldo"
          [dates]="dates()"
          [values]="likely()"
          [compare]="planned()"
          compareName="tylko stałe płatności"
          [format]="whole"
          [height]="280"
        />
        <ui-legend
          [items]="[
            { kind: 'above', label: 'Ze zwykłymi wydatkami' },
            { kind: 'dash', label: 'Tylko stałe płatności' },
          ]"
        />
        <ui-stats class="ruled">
          <ui-stat label="Dziś na kontach">{{ b.start | money }}</ui-stat>
          <ui-stat label="Stałe płatności">{{
            -store.data()!.totals.upcoming.amount | money: 'sign'
          }}</ui-stat>
          <ui-stat label="Znane wpływy">{{ store.data()!.totals.incoming | money: 'sign' }}</ui-stat>
          <ui-stat label="Zwykłe wydatki" [note]="whole(b.everyday) + ' dziennie'">{{
            -30 * b.everyday | money: 'sign'
          }}</ui-stat>
        </ui-stats>
        @if (b.skipped) {
          <p class="meta">
            {{ accounts(b.skipped) }} bez znanego salda. Możesz je wpisać w
            <a routerLink="/transakcje/konta">Kontach</a>.
          </p>
        }
        <ui-details label="Jak liczymy">
          <p>
            Od dzisiejszego salda kont odejmujemy stałe płatności i raty w ich dniach, a dodajemy stałe
            wpływy. Zwykłe wydatki to dzienna średnia z ostatnich 90 dni bez stałych płatności.
          </p>
        </ui-details>
      </ui-card>
      @if (biggest().length) {
        <ui-card heading="Co zmieni saldo najbardziej">
          <app-event-list [events]="biggest()" [dated]="true" />
        </ui-card>
      }
    } @else {
      <ui-card>
        <ui-empty
          icon="chart"
          heading="Nie znamy jeszcze salda kont"
          text="Wpisz saldo konta z dowolnego dnia albo wgraj wyciąg, który je zawiera, a policzymy, na co wystarczy."
        >
          <a uiButton="secondary" routerLink="/transakcje/konta">Zobacz konta</a>
        </ui-empty>
      </ui-card>
    }
  `,
})
export class BalancePage {
  protected readonly store = inject(BillsStore);
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly accounts = (n: number) => plural(n, 'konto', 'konta', 'kont');
  protected readonly b = computed(() => this.store.data()?.balance);
  protected readonly dates = computed(() => this.b()!.days.map((d) => d.date));
  protected readonly likely = computed(() => this.b()!.days.map((d) => d.likely));
  protected readonly planned = computed(() => this.b()!.days.map((d) => d.planned));
  protected readonly title = computed(() => {
    const low = lowest(this.b()!);
    return low.likely < 0
      ? `Może zabraknąć ${this.whole(-low.likely)}`
      : `Najmniej zostanie ${this.whole(low.likely)}`;
  });
  protected readonly lead = computed(() => {
    const low = lowest(this.b()!);
    return `Najniższe saldo wypada ${dayOfMonth(low.date)}.`;
  });
  protected readonly biggest = computed(() =>
    [...(this.store.data()?.events ?? [])]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, BIG)
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
}
