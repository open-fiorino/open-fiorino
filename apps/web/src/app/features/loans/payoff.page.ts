import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { debounce } from '../../core/debounce';
import { urlState } from '../../core/url-state';
import { LOAN_TABS } from '../../shell/nav';
import {
  Button,
  Card,
  capital,
  Details,
  Empty,
  Field,
  Legend,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  PageHeader,
  QuantityPipe,
  Segmented,
  Skeleton,
  Stat,
  Stats,
  Table,
  Tabs,
  TimeChart,
  UiInput,
} from '../../ui';
import { ending, gain, lines, type Order, ORDERS, type Payoff, span } from './payoff-model';

/** All loans together: when the last one ends and what some extra money a month would change. */
@Component({
  selector: 'app-payoff-page',
  imports: [
    Button,
    Card,
    Details,
    Empty,
    Field,
    FormsModule,
    Legend,
    MoneyPipe,
    Notice,
    PageHeader,
    QuantityPipe,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    Stats,
    Table,
    Tabs,
    TimeChart,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-page-header heading="Kredyty" lead="Kiedy znikną wszystkie i co zmieni dodatkowa kwota co miesiąc." />
    <ui-tabs label="Kredyty" [tabs]="tabs" />
    @if (data.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (d(); as d) {
      @if (d.loans.length) {
        <ui-card [heading]="title()" [lead]="lead()" [wash]="true">
          <div class="controls">
            <ui-field label="Dodatkowo co miesiąc" suffix="zł">
              <input
                uiInput
                type="number"
                min="0"
                max="1000000"
                step="50"
                inputmode="numeric"
                [ngModel]="typed()"
                (ngModelChange)="typed.set($event === null ? '' : '' + $event)"
              />
            </ui-field>
            @if (d.loans.length > 1) {
              <ui-segmented
                label="Kolejność spłaty"
                [options]="orders"
                [value]="order()"
                (valueChange)="set({ kolejnosc: $event })"
              />
            }
          </div>
          @if (d.loans.length > 1) {
            <p class="meta">{{ orderText() }}</p>
          }
          <ui-time-chart
            label="Suma do spłaty miesiąc po miesiącu"
            name="z planem"
            [neutral]="true"
            [dates]="chart().dates"
            [values]="chart().plan"
            [compare]="chart().now"
            compareName="same raty"
            [format]="whole"
            [height]="280"
          />
          <ui-legend
            [items]="[
              { kind: 'line', label: 'Z planem' },
              { kind: 'dash', label: 'Same raty' },
            ]"
          />
          <ui-stats class="ruled">
            <ui-stat label="Dziś do spłaty">{{ total() | money }}</ui-stat>
            <ui-stat label="Koniec z planem" [note]="'same raty: ' + ending(d.now)">{{
              capital(ending(plan()))
            }}</ui-stat>
            <ui-stat label="Odsetki do końca" [note]="'same raty: ' + whole(d.now.interest)">{{
              plan().interest | money
            }}</ui-stat>
            @if (plan().fees) {
              <ui-stat label="Prowizje za nadpłaty">{{ plan().fees | money }}</ui-stat>
            }
          </ui-stats>
          <ui-details label="Jak liczymy">
            <p>
              Każdy kredyt dostaje swoją ratę z harmonogramu. Dodatkowa kwota nadpłaca jeden kredyt naraz, ze
              skróceniem okresu. Gdy kredyt się skończy, jego rata przechodzi na następny. Prowizję za
              nadpłatę liczymy według umowy, a oszczędność podajemy już po niej.
            </p>
            <p>
              Najdroższy najpierw to metoda lawiny, a najmniejszy najpierw to metoda kuli śnieżnej. To
              wyliczenie, a nie porada.
            </p>
          </ui-details>
        </ui-card>

        <ui-card heading="Kiedy skończy się każdy kredyt">
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col">Kredyt</th>
                  <th scope="col" class="right">Oprocentowanie</th>
                  <th scope="col" class="right">Rata</th>
                  <th scope="col" class="right">Do spłaty</th>
                  <th scope="col" class="right">Same raty</th>
                  <th scope="col" class="right">Z planem</th>
                </tr>
              </thead>
              <tbody>
                @for (l of rows(); track l.id) {
                  <tr>
                    <th scope="row" class="lead">
                      <a class="open" [routerLink]="['/kredyty', l.id]">{{ l.name }}</a>
                      <span class="sub phone-only"
                        >{{ l.balance | money }}, {{ l.rate | qty }}%, rata {{ l.payment | money }}</span
                      >
                    </th>
                    <td class="right" data-label="Oprocentowanie">{{ l.rate | qty }}%</td>
                    <td class="right" data-label="Rata">{{ l.payment | money }}</td>
                    <td class="right" data-label="Do spłaty">{{ l.balance | money }}</td>
                    <td class="right nowrap" data-label="Same raty">{{ l.now }}</td>
                    <td class="right key nowrap">
                      <strong>{{ l.end }}</strong>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
        </ui-card>

        @if (d.loans.length > 1) {
          <ui-card heading="Porównanie">
            <ui-table class="compact">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Sposób</th>
                    <th scope="col" class="right">Koniec</th>
                    <th scope="col" class="right">Odsetki i prowizje</th>
                    <th scope="col" class="right">Oszczędność</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of comparison(); track c.name) {
                    <tr>
                      <th scope="row" class="lead">
                        {{ c.name }}<span class="sub phone-only">koniec {{ c.end }}</span>
                      </th>
                      <td class="right nowrap" data-label="Koniec">{{ c.end }}</td>
                      <td class="right" data-label="Odsetki i prowizje">{{ c.cost | money }}</td>
                      <td class="right key nowrap">
                        <strong [class.up]="c.saved > 0">{{ c.saved | money }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          </ui-card>
        }
      } @else {
        <ui-card>
          <ui-empty icon="home" heading="Nie ma czego spłacać" text="Plan pojawi się, gdy dodasz kredyt.">
            <a uiButton="secondary" routerLink="/kredyty">Zobacz kredyty</a>
          </ui-empty>
        </ui-card>
      }
    } @else if (!data.error()) {
      <ui-card><ui-skeleton [block]="320" /></ui-card>
    }
  `,
  styles: `
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 20px;
    }
    .controls ui-field {
      flex: 0 1 240px;
    }
    @media (max-width: 760px) {
      .controls ui-field {
        flex: 1 1 100%;
      }
    }
  `,
})
export class PayoffPage {
  protected readonly errorText = errorText;
  protected readonly tabs = LOAN_TABS;
  protected readonly orders = ORDERS;
  protected readonly capital = capital;
  protected readonly ending = ending;
  protected readonly whole = (x: number) => money(x, { digits: 0 });

  private readonly state = urlState({ kwota: '500', kolejnosc: 'avalanche' });
  protected readonly typed = signal(this.state().kwota);
  private readonly extra = computed(() => {
    const x = Number(this.state().kwota);
    return Number.isFinite(x) ? Math.min(1e6, Math.max(0, x)) : 0;
  });
  protected readonly order = computed<Order>(() =>
    this.state().kolejnosc === 'snowball' ? 'snowball' : 'avalanche',
  );
  protected readonly orderText = computed(() => ORDERS.find((o) => o.value === this.order())!.text);

  protected readonly data = get<Payoff>(() => ({ url: 'loans/payoff', query: { extra: this.extra() } }));
  protected readonly d = latest(this.data);
  protected readonly plan = computed(() => this.d()![this.order()]);
  protected readonly total = computed(() => this.d()!.loans.reduce((s, l) => s + l.balance, 0));
  protected readonly chart = computed(() => lines(this.d()!.now, this.plan()));

  protected readonly title = computed(() => `Bez kredytów: ${ending(this.plan())}`);
  protected readonly lead = computed(() => {
    const g = gain(this.d()!.now, this.plan());
    if (g.months <= 0)
      return g.saved > 0 ? `${this.whole(g.saved)} mniej odsetek` : 'Tak jak w harmonogramach.';
    return `${span(g.months)} wcześniej, ${this.whole(g.saved)} oszczędności`;
  });
  protected readonly rows = computed(() => {
    const { loans, now } = this.d()!;
    const end = (p: { loans: { id: number; end: string }[] }, id: number) =>
      p.loans.find((l) => l.id === id)!.end;
    const plan = this.plan();
    return loans
      .map((l) => ({
        ...l,
        key: end(plan, l.id),
        end: longMonth(end(plan, l.id)),
        now: longMonth(end(now, l.id)),
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  });
  protected readonly comparison = computed(() => {
    const d = this.d()!;
    return [
      { name: 'Same raty', plan: d.now },
      ...ORDERS.map((o) => ({ name: o.label, plan: d[o.value] })),
    ].map(({ name, plan }) => ({
      name,
      end: ending(plan),
      cost: plan.interest + plan.fees,
      saved: gain(d.now, plan).saved,
    }));
  });

  constructor() {
    debounce(this.typed, { set: (kwota) => this.set({ kwota: kwota || '0' }) });
  }

  protected set(change: Partial<{ kwota: string; kolejnosc: string }>) {
    this.state.update((s) => ({ ...s, ...change }));
  }
}
