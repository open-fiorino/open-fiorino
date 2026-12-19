import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Button, DayPipe, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import type { Holding } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** What is held, share by share; a row leads to its own screen. */
@Component({
  selector: 'app-holdings-table',
  imports: [TranslocoPipe, RouterLink, Table, Button, Pill, MoneyPipe, PercentPipe, QuantityPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact clickable">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ 'investments.asset' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.quantityShort' | transloco }}</th>
            <th scope="col" class="right extra">{{ 'investments.averagePrice' | transloco }}</th>
            <th scope="col" class="right extra">{{ 'investments.priceNow' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.session' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.value' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.share' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.gain' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.gainPercent' | transloco }}</th>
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
                  <span class="sub">{{
                    'investments.bondMaturity' | transloco: { label: b.label, maturity: (b.maturity | day) }
                  }}</span>
                  @if (h.quantity > 0) {
                    @if (b.rate !== null) {
                      <span class="sub">{{
                        'investments.bondYear'
                          | transloco
                            : { rate: (b.rate / 100 | pct: '' : 2), period: b.period, periods: b.periods }
                      }}</span>
                    } @else {
                      <span class="problem"
                        ><ui-pill kind="warn">{{ 'investments.noInterestTable' | transloco }}</ui-pill
                        ><span class="sub">{{
                          'investments.yearWithoutInterest' | transloco: { period: b.period }
                        }}</span></span
                      >
                    }
                  }
                } @else {
                  <span class="sub hide-phone">{{ h.symbol }}</span>
                }
                @if (h.quantity > 0) {
                  <span class="sub phone-only">{{
                    'investments.shares' | transloco: { quantity: (h.quantity | qty) }
                  }}</span>
                }
                @if (
                  !h.bond &&
                  h.quantity > 0 &&
                  (h.priceSource === 'traded' || h.stale) &&
                  h.priceStatus !== 'pending'
                ) {
                  <span class="problem">
                    <ui-pill kind="warn">{{
                      h.stale && h.priceSource === 'market'
                        ? ('investments.stalePrices' | transloco)
                        : ('investments.noPrices' | transloco)
                    }}</ui-pill>
                    @if (h.canChange) {
                      <button uiButton="link" [small]="true" type="button" (click)="fix.emit(h)">
                        {{ 'investments.fixPriceSource' | transloco }}
                      </button>
                    }
                  </span>
                }
              </th>
              <td class="right" [attr.data-label]="'investments.quantityShort' | transloco">
                {{ h.quantity | qty }}
              </td>
              <td class="right nowrap extra">{{ h.shown.avgCost | money: '' : h.shown.currency }}</td>
              <td class="right nowrap extra">{{ h.shown.price | money: '' : h.shown.currency }}</td>
              <td
                class="right nowrap"
                [attr.data-label]="'investments.session' | transloco"
                [class.up]="h.shown.day! > 0"
                [class.down]="h.shown.day! < 0"
              >
                {{ h.shown.dayPct | pct: 'sign' }}
              </td>
              <td class="right nowrap" [attr.data-label]="'investments.value' | transloco">
                {{ h.shown.value | money: '' : h.shown.currency }}
              </td>
              <td class="right nowrap" [attr.data-label]="'investments.share' | transloco">
                {{ h.share | pct }}
              </td>
              @let gain = h.quantity > 0 ? h.shown.profit : h.shown.total;
              <td
                class="right nowrap"
                [attr.data-label]="'investments.gain' | transloco"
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
        {{
          withSold()
            ? ('investments.hideSold' | transloco)
            : ('investments.showSold' | transloco: { length: sold().length })
        }}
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
