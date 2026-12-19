import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Button, DayPipe, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import type { Holding } from './model';

@Component({
  selector: 'app-holdings-table',
  imports: [Table, Button, Pill, MoneyPipe, PercentPipe, QuantityPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact">
      <table>
        <thead>
          <tr>
            <th scope="col">Walor</th>
            <th scope="col" class="right">Sztuki</th>
            <th scope="col" class="right">Średnia cena zakupu</th>
            <th scope="col" class="right">Cena teraz</th>
            <th scope="col" class="right">Wartość</th>
            <th scope="col" class="right">Zysk lub strata</th>
          </tr>
        </thead>
        <tbody>
          @for (h of shown(); track h.instrumentId) {
            <tr [class.selected]="h.instrumentId === selected()">
              <th scope="row" class="lead">
                <button
                  uiButton="link"
                  type="button"
                  [attr.aria-label]="'Pokaż wykres: ' + h.name"
                  (click)="pick.emit(h)"
                >
                  {{ h.name }}
                </button>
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
                  <span class="sub phone-only">{{ h.quantity | qty }} szt., {{ h.value | money }}</span>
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
              <td class="right" data-label="Średnia cena zakupu">
                @if (h.quote; as q) {
                  {{ q.avgCost | money: '' : q.currency }}
                } @else {
                  {{ h.avgCost | money }}
                }
              </td>
              <td class="right" data-label="Cena teraz">
                <span
                  >{{ h.quote ? (h.quote.price | money: '' : h.quote.currency) : (h.price | money)
                  }}<span class="sub">{{ h.priceDate | day }}</span></span
                >
              </td>
              <td class="right" data-label="Wartość">
                <span
                  >{{ h.value | money }}
                  @if (foreign(h); as q) {
                    <span class="sub">{{ q.value | money: '' : q.currency }}</span>
                  }
                  <span class="sub">{{ h.share | pct }} portfela</span></span
                >
              </td>
              <td class="right key">
                @if (h.quantity > 0) {
                  <span [class.up]="h.profit > 0" [class.down]="h.profit < 0"
                    ><strong>{{ h.profit | money: 'sign' }}</strong
                    ><span class="sub">{{ h.profitPct | pct: 'sign' }}</span>
                    @if (foreign(h); as q) {
                      <span class="sub">{{ q.profit | money: 'sign' : q.currency }}</span>
                    }
                  </span>
                  @if (h.realized) {
                    <span class="sub">ze sprzedaży {{ h.realized | money: 'sign' }}</span>
                  }
                } @else {
                  <span [class.up]="h.total > 0" [class.down]="h.total < 0"
                    ><strong>{{ h.total | money: 'sign' }}</strong
                    ><span class="sub">po sprzedaży</span></span
                  >
                }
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
    .problem {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
    }
    th button {
      min-height: 32px;
      padding: 0;
      font-size: 1rem;
      text-align: left;
      white-space: normal;
    }
  `,
})
export class HoldingsTable {
  readonly holdings = input.required<Holding[]>();
  readonly selected = input<number | null>(null);
  readonly pick = output<Holding>();
  readonly fix = output<Holding>();
  protected readonly withSold = signal(false);
  protected readonly sold = computed(() => this.holdings().filter((h) => h.quantity === 0));
  protected readonly foreign = (h: Holding) => (h.quote && h.quote.currency !== 'PLN' ? h.quote : null);
  protected readonly shown = computed(() => this.holdings().filter((h) => h.quantity > 0 || this.withSold()));
}
