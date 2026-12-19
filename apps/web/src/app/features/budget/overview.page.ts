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

/** The month in one look: the pace of spending, what is left over and what is still to be paid. */
@Component({
  selector: 'app-budget-overview',
  imports: [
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
      <ui-card [heading]="title()" [lead]="lead()" [wash]="true">
        <ui-time-chart
          [label]="'Wydatki dzień po dniu, ' + longMonth(b.month)"
          name="wydane"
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
          <ui-stat label="Wpływy">{{ b.income | money }}</ui-stat>
          <ui-stat label="Wydatki" [note]="b.usual === null ? '' : 'zwykle ' + whole(b.usual)">{{
            b.expenses | money
          }}</ui-stat>
          <ui-stat label="Odłożone" [note]="savedShare()" [tone]="b.saved < 0 ? 'down' : 'up'">{{
            b.saved | money: 'sign'
          }}</ui-stat>
          @if (b.cushion !== null) {
            <ui-stat label="Poduszka" [note]="'na kontach ' + whole(b.balance!)">{{ cushion() }}</ui-stat>
          }
        </ui-stats>
        <ui-details label="Jak liczymy">
          <p>
            Przelewy między własnymi kontami nie są wpływem ani wydatkiem. „Zwykle” to średnia z najwyżej 3
            miesięcy przed tym miesiącem, a prognoza do końca miesiąca zakłada takie samo dzienne tempo.
          </p>
          <p>
            Poduszka mówi, na ile miesięcy zwykłych wydatków wystarczy pieniędzy z kont. Inwestycji do niej
            nie wliczamy.
          </p>
        </ui-details>
      </ui-card>

      <div class="pair">
        @if (categories().length) {
          <ui-card heading="Na co poszło">
            <a uiCardActions uiButton="link" routerLink="/budzet/wydatki" [queryParams]="store.scope()"
              >Wszystkie wydatki</a
            >
            <ui-compare-bars label="Największe kategorie" previousName="zwykle" [rows]="categories()" />
          </ui-card>
        }
        @if (coming(); as c) {
          <ui-card heading="Najbliższe płatności" [lead]="c.text">
            <a uiCardActions uiButton="link" routerLink="/rachunki">Kalendarz</a>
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
    return `${this.whole(b.expenses)} wydane ${inMonth(b.month)}`;
  });
  protected readonly lead = computed(() => {
    const b = this.store.b()!;
    const diff = againstPrevious(b);
    if (diff === null) return '';
    const day = b.month === thisMonth() ? ' o tej porze' : '';
    if (Math.abs(diff) < 1) return `Tyle samo co ${inMonth(before(b.month))}${day}`;
    return `${this.whole(Math.abs(diff))} ${diff > 0 ? 'więcej' : 'mniej'} niż ${inMonth(before(b.month))}${day}`;
  });
  protected readonly legend = computed<LegendItem[]>(() => {
    const l = this.lines();
    return [
      { kind: 'line', label: 'Wydane' },
      ...(l.ahead ? [{ kind: 'dotted' as const, label: 'Zwykłe tempo' }] : []),
      ...(l.previous ? [{ kind: 'dash' as const, label: this.monthBefore() }] : []),
    ];
  });
  protected readonly savedShare = computed(() => {
    const b = this.store.b()!;
    return b.income > 0 ? `${percent(b.saved / b.income, { digits: 0 })} wpływów` : '';
  });
  protected readonly cushion = computed(() => {
    const n = this.store.b()!.cushion!;
    return Number.isInteger(n)
      ? plural(n, 'miesiąc', 'miesiące', 'miesięcy')
      : `${String(n).replace('.', ',')} miesiąca`;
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
    return { events: events.slice(0, 5), text: `W 30 dni zejdzie ${this.whole(d.totals.upcoming.amount)}` };
  });
}
