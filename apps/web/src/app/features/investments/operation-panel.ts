import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  DayPipe,
  Dialog,
  Facts,
  money,
  MoneyPipe,
  NotePipe,
  Notice,
  percent,
  plural,
  quantity,
  QuantityPipe,
  QuotePipe,
  quote,
  ShareButton,
  shortQuote,
  Skeleton,
  TimeChart,
} from '../../ui';
import { lasting, operationName, type OperationDetail, SOURCE_NAMES } from './model';
import { SharePurchase } from './share-results';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { locale, tr } from '../../core/i18n';

const RATE_SOURCES = {
  entered: tr('investments.rateTyped'),
  account: tr('investments.rateFromAmount'),
  nbp: tr('investments.rateNbp'),
};

/**
 * The close look at one operation in the side panel: what it was, what came of it and, for a purchase or a
 * sale, how the price went since. Opens from the address (`?operation=12`) over any screen of the section.
 * It steps aside while its purchase is shared and comes back after.
 */
@Component({
  selector: 'app-operation-panel',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    DayPipe,
    Dialog,
    Facts,
    MoneyPipe,
    Notice,
    QuantityPipe,
    RouterLink,
    ShareButton,
    SharePurchase,
    Skeleton,
    TimeChart,
    QuotePipe,
    NotePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="heading()"
      [side]="true"
      [open]="store.operation() !== null && !sharing()"
      (openChange)="$event || sharing() || store.openOperation(null)"
    >
      @if (data.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      } @else if (o(); as o) {
        <div class="head">
          <div class="top">
            <strong class="big num">{{ o.shown.amount | money: 'sign' : o.shown.currency }}</strong>
            @if (o.canShare) {
              <ui-share-button
                [label]="'investments.sharePurchase' | transloco"
                (pressed)="sharing.set(true)"
              />
            }
          </div>
          <span class="meta">{{ o.time | day }} · {{ o.account }}</span>
        </div>

        @if (outcome(); as r) {
          <section class="outcome" [class.gain]="r.result > 0" [class.loss]="r.result < 0">
            <span class="meta">{{ r.label }}</span>
            <strong class="num">{{ r.text }}</strong>
            <span class="meta">{{ r.note }}</span>
          </section>
        }

        @if (o.prices.length > 1) {
          <ui-time-chart
            [label]="'investments.priceAround' | transloco"
            [name]="'investments.priceInline' | transloco"
            [referenceName]="'investments.tradePriceInline' | transloco"
            [neutral]="true"
            [dates]="dates()"
            [values]="closes()"
            [reference]="paid()"
            [markers]="markers()"
            [format]="price()"
            [axis]="priceAxis"
            [height]="220"
          />
        }

        <dl uiFacts>
          @if (o.quantity !== null) {
            <dt>{{ 'investments.quantityShort' | transloco }}</dt>
            <dd>{{ o.quantity | qty }}</dd>
          }
          @if (o.shown.price !== null) {
            <dt>{{ 'investments.pricePerShare' | transloco }}</dt>
            <dd>{{ o.shown.price | quote: o.shown.priceCurrency }}</dd>
          }
          @if (o.rate; as r) {
            <dt>{{ 'investments.exchangeRate' | transloco }}</dt>
            <dd>
              1 {{ r.from }} = {{ rate(r.rate) }}
              {{ r.to === 'PLN' ? ('investments.currencyPln' | transloco) : r.to }}
              <span class="meta">{{ rateSources[r.source] }}</span>
            </dd>
          }
          @if (o.currency !== o.shown.currency) {
            <dt>{{ 'investments.onAccount' | transloco }}</dt>
            <dd>{{ o.amount | money: 'sign' : o.currency }}</dd>
          }
          @if (o.purchase; as p) {
            <dt>{{ 'investments.priceNow' | transloco }}</dt>
            <dd>
              {{ p.price | quote: o.resultCurrency }}
              <span class="meta">{{ p.priceDate | day }}</span>
            </dd>
            @if (p.quantity) {
              <dt>{{ 'investments.worthToday' | transloco }}</dt>
              <dd>{{ p.value | money: '' : o.resultCurrency }}</dd>
            }
            @if (p.sold) {
              <dt>{{ 'investments.alreadySold' | transloco }}</dt>
              <dd>
                {{ 'investments.soldShares' | transloco: { sold: (p.sold | qty) } }}
                <span class="meta">{{
                  'investments.resultValue'
                    | transloco: { soldResult: (p.soldResult | money: 'sign' : o.resultCurrency) }
                }}</span>
              </dd>
            }
          }
          @if (o.sale; as s) {
            <dt>{{ 'investments.costWas' | transloco }}</dt>
            <dd>{{ s.cost | money: '' : o.resultCurrency }}</dd>
            <dt>{{ 'investments.wouldBeWorth' | transloco }}</dt>
            <dd>
              {{ s.now | money: '' : o.resultCurrency }}
              <span class="meta">{{ afterSale(s.difference) }}</span>
            </dd>
          }
          @if (o.payout; as d) {
            @if (d.tax) {
              <dt>{{ 'investments.withheld' | transloco }}</dt>
              <dd>{{ d.tax | money: '' : o.shown.currency }}</dd>
              <dt>{{ 'investments.toAccount' | transloco }}</dt>
              <dd>{{ d.net | money: '' : o.shown.currency }}</dd>
            }
            <dt>{{ 'investments.allPayoutsOfCompany' | transloco }}</dt>
            <dd>
              {{ d.total | money: '' : d.totalCurrency }}
              <span class="meta">{{
                'investments.payoutsBeforeTax' | transloco: { count: payouts(d.count) }
              }}</span>
            </dd>
          }
          <dt>{{ 'investments.source' | transloco }}</dt>
          <dd>{{ sources[o.source] }}</dd>
          @if (o.comment) {
            <dt>{{ 'common.description' | transloco }}</dt>
            <dd>{{ o.comment | note }}</dd>
          }
        </dl>

        @if (o.sale?.lots?.length) {
          <section>
            <h3>{{ 'investments.fromWhichBuys' | transloco }}</h3>
            <ul>
              @for (l of o.sale!.lots; track l.id) {
                <li>
                  <button uiButton="link" type="button" (click)="store.openOperation(l.id)">
                    {{ l.date | day }}
                  </button>
                  <span class="meta">{{
                    'investments.sharesAtCost'
                      | transloco
                        : { quantity: (l.quantity | qty), cost: (l.cost | money: '' : o.resultCurrency) }
                  }}</span>
                  <span class="num" [class.up]="l.result > 0" [class.down]="l.result < 0">{{
                    l.result | money: 'sign' : o.resultCurrency
                  }}</span>
                </li>
              }
            </ul>
          </section>
        }

        @if (form.message()) {
          <ui-notice kind="error">{{ form.message() }}</ui-notice>
        }
        <ui-actions class="foot">
          @if (o.instrumentId) {
            <a
              uiButton="secondary"
              [routerLink]="['/investments/assets', o.instrumentId]"
              [queryParams]="store.scope()"
              >{{ 'investments.seeAsset' | transloco: { symbol: o.symbol } }}</a
            >
          }
          @if (o.canChange) {
            @if (confirming()) {
              <button uiButton="danger" type="button" [busy]="form.busy()" (click)="remove(o)">
                {{ 'investments.confirmRemove' | transloco }}
              </button>
            } @else {
              <button uiButton="secondary" type="button" (click)="confirming.set(true)">
                {{ 'investments.removeOperation' | transloco }}
              </button>
            }
          }
        </ui-actions>
      } @else {
        <ui-skeleton [block]="320" />
      }
    </ui-dialog>
    @if (o()?.canShare) {
      <app-share-purchase [(open)]="sharing" [operation]="o()!.id" />
    }
  `,
  styles: `
    .head {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .big {
      font-size: var(--type-2xl);
      line-height: 1.15;
      letter-spacing: var(--tight);
    }
    .outcome {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 14px 16px;
      border-radius: var(--radius-s);
      background: var(--sunk);
    }
    .outcome strong {
      font-size: var(--type-l);
    }
    .outcome.gain {
      background: var(--ok-soft);
    }
    .outcome.loss {
      background: var(--err-soft);
    }
    .outcome.gain strong {
      color: var(--ok);
    }
    .outcome.loss strong {
      color: var(--err);
    }
    .outcome .meta {
      color: var(--text);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 12px;
      min-height: 44px;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border-bottom: 0;
    }
    .foot {
      margin-top: auto;
    }
  `,
})
export class OperationPanel {
  private readonly api = inject(Api);
  protected readonly store = inject(InvestmentsStore);
  protected readonly form = new Submit();
  protected readonly errorText = errorText;
  protected readonly sources = SOURCE_NAMES;
  protected readonly rateSources = RATE_SOURCES;
  protected readonly sharing = linkedSignal<number | null, boolean>({
    source: () => this.store.operation(),
    computation: () => false,
  });
  protected readonly confirming = linkedSignal<number | null, boolean>({
    source: () => this.store.operation(),
    computation: () => false,
  });

  protected readonly data = get<OperationDetail>(() => {
    this.store.version();
    const id = this.store.operation();
    return id === null
      ? undefined
      : { url: `investments/operations/${id}`, query: { money: this.store.money() } };
  });
  protected readonly o = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  protected readonly heading = computed(() => {
    const o = this.o();
    return o ? `${operationName(o)}${o.name ? `: ${o.name}` : ''}` : tr('investments.operation');
  });

  /** The one sentence the panel is opened for: did it pay off. */
  protected readonly outcome = computed(() => {
    const o = this.o();
    const r = o?.purchase ?? o?.sale;
    if (!o || !r) return null;
    const share = r.resultPct === null ? '' : ` · ${percent(r.resultPct, { sign: true })}`;
    const text = money(r.result, { sign: true, currency: o.resultCurrency }) + share;
    if (o.sale) {
      const first = o.sale.lots[0]?.date;
      return {
        label: tr('investments.saleResult'),
        result: r.result,
        text,
        note: first ? tr('investments.heldFor', { first: lasting(first, o.date) }) : '',
      };
    }
    const left = o.purchase!.quantity;
    return {
      label: left ? tr('investments.buyResult') : tr('investments.buyResultSold'),
      result: r.result,
      text,
      note: left
        ? tr('investments.stillHeld', { left: quantity(left), count: plural(o.days, 'common.dayCount') })
        : '',
    };
  });

  protected readonly dates = computed(() => this.o()?.prices.map((p) => p.date) ?? []);
  protected readonly closes = computed(() => this.o()?.prices.map((p) => p.close) ?? []);
  /** The price of the trade as a level. */
  protected readonly paid = computed(() => {
    const o = this.o();
    const price = o?.sharePrice;
    return o && price ? o.prices.map(() => price) : null;
  });
  protected readonly markers = computed(() => {
    const o = this.o();
    if (!o || (o.type !== 'buy' && o.type !== 'sell')) return [];
    return [
      {
        date: o.date,
        kind: o.type,
        text: tr('investments.operationShares', {
          name: operationName(o),
          quantity: quantity(o.quantity ?? 0),
        }),
      },
    ];
  });
  protected readonly price = computed(() => {
    const currency = this.o()?.resultCurrency ?? 'PLN';
    return (x: number) => quote(x, { currency });
  });
  protected readonly priceAxis = shortQuote;

  protected rate = (x: number) =>
    x.toLocaleString(locale(), { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  protected payouts = (n: number) => plural(n, 'investments.payoutCount');
  protected afterSale(x: number) {
    if (Math.abs(x) < 0.5) return tr('investments.sameAsSaleDay');
    return tr('investments.comparedWithSale', {
      amount: money(Math.abs(x), { digits: 0, currency: this.o()?.resultCurrency }),
      word: x > 0 ? tr('investments.more') : tr('investments.less'),
    });
  }

  protected async remove(o: OperationDetail) {
    if (!(await this.form.run(() => this.api.delete(`investments/operations/${o.id}`)))) return;
    this.store.openOperation(null);
    this.store.reload();
  }
}
