import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { errorText, get, getPage, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Amount,
  type Bar,
  BarChart,
  Card,
  DayPipe,
  Details,
  Empty,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  Pagination,
  Segmented,
  SHORT_MONTHS,
  Skeleton,
  Stat,
  Table,
  Stats,
} from '../../ui';
import type { Dividend, DividendYear } from './model';
import { InvestmentsStore } from './store';

/** Dividends of one year month by month, then every payout with the tax taken from it. */
@Component({
  selector: 'app-dividends-card',
  imports: [
    Stats,
    Amount,
    BarChart,
    Card,
    DayPipe,
    Details,
    Empty,
    MoneyPipe,
    Notice,
    Pagination,
    Segmented,
    Skeleton,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summary(); as y) {
      @if (y.years.length) {
        <ui-card [heading]="'Dywidendy ' + y.year" lead="Kwoty w złotych po kursie NBP z dnia wypłaty.">
          @if (y.years.length > 1) {
            <ui-segmented
              uiCardActions
              label="Rok"
              [options]="years()"
              [value]="y.year"
              (valueChange)="url.set({ rok: '' + $event })"
            />
          }
          <ui-stats>
            <ui-stat label="Przed podatkiem">{{ y.gross | money }}</ui-stat>
            <ui-stat label="Podatek pobrany przy wypłacie">{{ y.tax | money }}</ui-stat>
            <ui-stat label="Na rachunek">{{ y.net | money }}</ui-stat>
          </ui-stats>
          <ui-bar-chart
            [label]="'Dywidendy przed podatkiem w ' + y.year + ', miesiąc po miesiącu'"
            [bars]="bars()"
            [height]="180"
            [format]="whole"
          />
          @if (list.error(); as e) {
            <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
          }
          @if (rows(); as r) {
            <h3>Wszystkie wypłaty ({{ r.total }})</h3>
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Spółka</th>
                    <th scope="col">Data</th>
                    <th scope="col" class="right">Przed podatkiem</th>
                    <th scope="col" class="right">Pobrany podatek</th>
                    <th scope="col" class="right">Stawka</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of r.items; track d.id) {
                    <tr>
                      <th scope="row" class="lead">
                        <button type="button" class="open" (click)="store.openOperation(d.id)">
                          {{ d.name }}
                        </button>
                        <span class="sub">{{ d.symbol }} · {{ d.account }}</span>
                        <span class="sub phone-only"
                          >{{ d.date | day }}, podatek {{ d.tax | money: '' : d.currency }} ({{
                            rate(d)
                          }})</span
                        >
                      </th>
                      <td data-label="Data" class="nowrap hide-phone">{{ d.date | day }}</td>
                      <td class="right key">
                        <ui-amount
                          [amount]="d.gross"
                          [currency]="d.currency"
                          [pln]="d.rate === null ? null : d.gross * d.rate"
                          [sign]="false"
                        />
                      </td>
                      <td class="right" data-label="Pobrany podatek">
                        <ui-amount
                          [amount]="d.tax"
                          [currency]="d.currency"
                          [pln]="d.rate === null ? null : d.tax * d.rate"
                          [sign]="false"
                        />
                      </td>
                      <td class="right" data-label="Stawka">{{ rate(d) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
            <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
          } @else {
            <ui-skeleton [block]="120" />
          }
          <ui-details label="Jak liczymy">
            <p>
              Podatek to kwota pobrana u źródła tego samego dnia co wypłata. Gdy wypłat jednej spółki jest
              tego dnia kilka, dzielimy go według ich wielkości. Stawka to podatek podzielony przez kwotę
              przed podatkiem. Rozliczenie w PIT-38 jest w zakładce Podatki.
            </p>
          </ui-details>
        </ui-card>
      } @else {
        <ui-card>
          <ui-empty
            icon="jar"
            heading="Nie było jeszcze dywidend"
            text="Każda wypłata z historii rachunku pojawi się tutaj z pobranym podatkiem."
          />
        </ui-card>
      }
    } @else if (year.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
  `,
  styles: `
    h3 {
      margin: 8px 0 0;
      font-size: var(--type-base);
    }
  `,
})
export class DividendsCard {
  protected readonly store = inject(InvestmentsStore);
  readonly account = input<number | null>(null);
  readonly accountType = input<string | null>(null);
  /** Reads again when it changes. */
  readonly version = input(0);
  protected readonly errorText = errorText;
  protected readonly size = 10;
  protected readonly url = urlState({ rok: '' });
  protected readonly whole = (x: number) => money(x, { digits: 0 });

  protected readonly year = get<DividendYear>(() => {
    this.version();
    return {
      url: 'investments/dividends/year',
      query: { account: this.account(), type: this.accountType(), year: this.url().rok || null },
    };
  });
  protected readonly summary = latest(this.year);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.summary()?.year, this.account(), this.accountType()],
    computation: () => 1,
  });
  protected readonly list = getPage<Dividend>(() => {
    this.version();
    const y = this.summary()?.year;
    return y
      ? {
          url: 'investments/dividends',
          query: {
            account: this.account(),
            accountType: this.accountType(),
            from: `${y}-01-01`,
            to: `${y}-12-31`,
            page: this.page(),
            pageSize: this.size,
          },
        }
      : undefined;
  });
  protected readonly rows = latest(this.list);

  protected readonly years = computed(() =>
    [...(this.summary()?.years ?? [])].reverse().map((y) => ({ value: y, label: String(y) })),
  );
  protected readonly bars = computed<Bar[]>(() => {
    const y = this.summary();
    if (!y) return [];
    return y.months.map((m, i) => ({
      label: SHORT_MONTHS[i],
      name: longMonth(`${y.year}-${String(i + 1).padStart(2, '0')}`),
      value: m.gross,
    }));
  });

  protected rate(d: Dividend) {
    if (!d.gross) return '—';
    return `${Math.round((d.tax / d.gross) * 1000) / 10}%`.replace('.', ',');
  }
}
