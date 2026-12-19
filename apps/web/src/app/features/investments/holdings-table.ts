import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Button, DayPipe, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import type { Holding } from './model';
import { InvestmentsStore } from './store';

/** What is held, share by share; a row leads to its own screen. */
@Component({
  selector: 'app-holdings-table',
  imports: [RouterLink, Table, Button, Pill, MoneyPipe, PercentPipe, QuantityPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact clickable">
      <table>
        <thead>
          <tr>
            <th scope="col">Walor</th>
            <th scope="col" class="right">Sztuki</th>
            <th scope="col" class="right extra">Średnia cena</th>
            <th scope="col" class="right extra">Cena teraz</th>
            <th scope="col" class="right">Sesja</th>
            <th scope="col" class="right">Wartość</th>
            <th scope="col" class="right">Udział</th>
            <th scope="col" class="right">Zysk lub strata</th>
            <th scope="col" class="right">Zysk %</th>
          </tr>
        </thead>
        <tbody>
          @for (h of shown(); track h.instrumentId) {
            <tr>
              <th scope="row" class="lead">
                <a
                  class="open"
                  [routerLink]="['/investments/assets', h.instrumentId]"
                  [queryParams]="store.scope()"
                  >{{ h.name }}</a
                >
                @if (h.bond; as b) {
                  <span class="sub">{{ b.label }}, wykup {{ b.maturity | day }}</span>
                  @if (h.quantity > 0) {
                    @if (b.rate !== null) {
                      <span class="sub"
                        >{{ b.rate / 100 | pct: '' : 2 }} w roku {{ b.period }} z {{ b.periods }}</span
                      >
                    } @else {
                      <span class="problem"
                        ><ui-pill kind="warn">bez tabeli odsetek</ui-pill
                        ><span class="sub">rok {{ b.period }} liczony bez odsetek</span></span
                      >
                    }
                  }
                } @else {
                  <span class="sub hide-phone">{{ h.symbol }}</span>
                }
                @if (h.quantity > 0) {
                  <span class="sub phone-only">{{ h.quantity | qty }} szt.</span>
                }
                @if (
                  !h.bond &&
                  h.quantity > 0 &&
                  (h.priceSource === 'traded' || h.stale) &&
                  h.priceStatus !== 'pending'
                ) {
                  <span class="problem">
                    <ui-pill kind="warn">{{
                      h.stale && h.priceSource === 'market' ? 'stare notowania' : 'bez notowań'
                    }}</ui-pill>
                    @if (h.canChange) {
                      <button uiButton="link" [small]="true" type="button" (click)="fix.emit(h)">
                        Popraw źródło cen
                      </button>
                    }
                  </span>
                }
              </th>
              <td class="right" data-label="Sztuki">{{ h.quantity | qty }}</td>
              <td class="right nowrap extra">{{ h.shown.avgCost | money: '' : h.shown.currency }}</td>
              <td class="right nowrap extra">{{ h.shown.price | money: '' : h.shown.currency }}</td>
              <td
                class="right nowrap"
                data-label="Sesja"
                [class.up]="h.shown.day! > 0"
                [class.down]="h.shown.day! < 0"
              >
                {{ h.shown.dayPct | pct: 'sign' }}
              </td>
              <td class="right nowrap" data-label="Wartość">
                {{ h.shown.value | money: '' : h.shown.currency }}
              </td>
              <td class="right nowrap" data-label="Udział">{{ h.share | pct }}</td>
              @let gain = h.quantity > 0 ? h.shown.profit : h.shown.total;
              <td
                class="right nowrap"
                data-label="Zysk lub strata"
                [class.up]="gain > 0"
                [class.down]="gain < 0"
              >
                <strong>{{ gain | money: 'sign' : h.shown.currency }}</strong>
              </td>
              <td class="right key nowrap" [class.up]="gain > 0" [class.down]="gain < 0">
                <strong class="phone-only amount">{{
                  (h.quantity > 0 ? h.shown.value : gain)
                    | money: (h.quantity > 0 ? '' : 'sign') : h.shown.currency
                }}</strong>
                {{ (h.quantity > 0 ? h.shown.profitPct : null) | pct: 'sign' }}
              </td>
            </tr>
          }
        </tbody>
      </table>
    </ui-table>
    @if (sold().length) {
      <button uiButton="link" type="button" (click)="withSold.set(!withSold())">
        {{ withSold() ? 'Ukryj sprzedane' : 'Pokaż sprzedane (' + sold().length + ')' }}
      </button>
    }
  `,
  styles: `
    .amount {
      color: var(--text);
      font-weight: 500;
    }
    .problem {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
    }
  `,
})
export class HoldingsTable {
  readonly holdings = input.required<Holding[]>();
  protected readonly store = inject(InvestmentsStore);
  readonly fix = output<Holding>();
  protected readonly withSold = signal(false);
  protected readonly sold = computed(() => this.holdings().filter((h) => h.quantity === 0));
  protected readonly shown = computed(() => this.holdings().filter((h) => h.quantity > 0 || this.withSold()));
}
