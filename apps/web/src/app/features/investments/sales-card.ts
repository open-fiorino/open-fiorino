import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { errorText, get } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Card,
  DayPipe,
  Details,
  MoneyPipe,
  Notice,
  Pagination,
  PercentPipe,
  QuantityPipe,
  Segmented,
  Stat,
  Table,
} from '../../ui';
import type { Sales } from './model';

/** Finished sales with their result, also of shares bought again later. */
@Component({
  selector: 'app-sales-card',
  imports: [
    Card,
    DayPipe,
    Details,
    MoneyPipe,
    Notice,
    Pagination,
    PercentPipe,
    QuantityPipe,
    Segmented,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sales(); as s) {
      @if (s.years.length) {
        <ui-card
          heading="Sprzedane"
          lead="Każda sprzedaż z jej wynikiem, także gdy walor został potem dokupiony."
          data-testid="sales"
        >
          @if (s.years.length > 1) {
            <ui-segmented
              uiCardActions
              label="Rok sprzedaży"
              [options]="years()"
              [value]="url().sprzedane"
              (valueChange)="url.set({ sprzedane: $event })"
            />
          }
          <div class="stats">
            <ui-stat
              label="Wynik"
              [tone]="s.totals.result < 0 ? 'down' : s.totals.result > 0 ? 'up' : 'none'"
              >{{ s.totals.result | money: 'sign' }}</ui-stat
            >
            <ui-stat label="Sprzedane za">{{ s.totals.amount | money }}</ui-stat>
            <ui-stat label="Kosztowały">{{ s.totals.cost | money }}</ui-stat>
          </div>
          <ui-table class="compact">
            <table>
              <thead>
                <tr>
                  <th scope="col">Walor</th>
                  <th scope="col">Kupione</th>
                  <th scope="col">Sprzedane</th>
                  <th scope="col" class="right">Sztuki</th>
                  <th scope="col" class="right">Koszt</th>
                  <th scope="col" class="right">Sprzedane za</th>
                  <th scope="col" class="right">Zysk lub strata</th>
                </tr>
              </thead>
              <tbody>
                @for (x of shown(); track x.id) {
                  <tr>
                    <th scope="row" class="lead">
                      {{ x.name }}
                      <span class="sub">{{ x.symbol }} · {{ x.account }}</span>
                      <span class="sub phone-only"
                        >{{ x.date | day }}, {{ x.quantity | qty }} szt. za {{ x.amount | money }}</span
                      >
                    </th>
                    <td data-label="Kupione">
                      {{ x.boughtFrom | day }}
                      @if (x.boughtTo !== x.boughtFrom) {
                        <span class="sub">do {{ x.boughtTo | day }}</span>
                      }
                    </td>
                    <td data-label="Sprzedane" class="nowrap">{{ x.date | day }}</td>
                    <td class="right" data-label="Sztuki">{{ x.quantity | qty }}</td>
                    <td class="right" data-label="Koszt">
                      {{ x.cost | money }}
                      @if (x.quote; as q) {
                        <span class="sub">{{ q.cost | money: '' : q.currency }}</span>
                      }
                    </td>
                    <td class="right" data-label="Sprzedane za">
                      {{ x.amount | money }}
                      @if (x.quote; as q) {
                        <span class="sub">{{ q.amount | money: '' : q.currency }}</span>
                      }
                    </td>
                    <td class="right key">
                      <span [class.up]="x.result > 0" [class.down]="x.result < 0"
                        ><strong>{{ x.result | money: 'sign' }}</strong
                        ><span class="sub">{{ x.resultPct | pct: 'sign' }}</span>
                        @if (x.quote; as q) {
                          <span class="sub">{{ q.result | money: 'sign' : q.currency }}</span>
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
          <ui-pagination [(page)]="page" [total]="s.items.length" [pageSize]="size" />
          <ui-details label="Jak liczymy">
            <p>
              Najpierw sprzedają się akcje kupione najwcześniej, osobno na każdym rachunku. Koszt i kwotę
              sprzedaży w obcej walucie przeliczamy na złote po kursie z dnia każdej z nich, więc wynik w
              złotych zawiera też zmianę kursu. Prowizje i dywidendy są osobno, w podsumowaniu portfela.
            </p>
          </ui-details>
        </ui-card>
      }
    } @else if (list.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
  `,
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
    }
  `,
})
export class SalesCard {
  readonly account = input<number | null>(null);
  readonly accountType = input<string | null>(null);
  readonly instrument = input<number | null>(null);
  protected readonly errorText = errorText;
  protected readonly size = 10;
  protected readonly url = urlState({ sprzedane: '' });

  protected readonly list = get<Sales>(() => ({
    url: 'investments/sales',
    query: {
      account: this.account(),
      type: this.accountType(),
      instrument: this.instrument(),
      year: this.url().sprzedane || null,
    },
  }));
  protected readonly sales = linkedSignal<Sales | undefined, Sales | undefined>({
    source: () => (this.list.hasValue() ? this.list.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  protected readonly years = computed(() => [
    ...(this.sales()?.years ?? []).map((y) => ({ value: String(y), label: String(y) })).reverse(),
    { value: '', label: 'Wszystkie' },
  ]);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.url().sprzedane, this.account(), this.accountType(), this.instrument()],
    computation: () => 1,
  });
  protected readonly shown = computed(() =>
    (this.sales()?.items ?? []).slice((this.page() - 1) * this.size, this.page() * this.size),
  );

  reload() {
    this.list.reload();
  }
}
