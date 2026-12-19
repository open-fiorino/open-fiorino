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
  Notice,
  percent,
  plural,
  quantity,
  QuantityPipe,
  Skeleton,
  TimeChart,
} from '../../ui';
import { lasting, OPERATION_NAMES, type OperationDetail, SOURCE_NAMES } from './model';
import { InvestmentsStore } from './store';

const RATE_SOURCES = { entered: 'wpisany ręcznie', account: 'z kwoty na rachunku', nbp: 'średni NBP' };

/**
 * The close look at one operation in the side panel: what it was, what came of it and, for a purchase or a
 * sale, how the price went since. Opens from the address (`?operation=12`) over any screen of the section.
 */
@Component({
  selector: 'app-operation-panel',
  imports: [
    Actions,
    Button,
    DayPipe,
    Dialog,
    Facts,
    MoneyPipe,
    Notice,
    QuantityPipe,
    RouterLink,
    Skeleton,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="heading()"
      [side]="true"
      [open]="store.operation() !== null"
      (openChange)="$event || store.openOperation(null)"
    >
      @if (data.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      } @else if (o(); as o) {
        <div class="head">
          <strong class="big num">{{ o.shown.amount | money: 'sign' : o.shown.currency }}</strong>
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
            label="Cena przed i po transakcji"
            name="cena"
            referenceName="cena z transakcji"
            [neutral]="true"
            [dates]="dates()"
            [values]="closes()"
            [reference]="paid()"
            [markers]="markers()"
            [format]="price()"
            [height]="220"
          />
        }

        <dl uiFacts>
          @if (o.quantity !== null) {
            <dt>Sztuki</dt>
            <dd>{{ o.quantity | qty }}</dd>
          }
          @if (o.shown.price !== null) {
            <dt>Cena za sztukę</dt>
            <dd>{{ o.shown.price | money: '' : o.shown.priceCurrency }}</dd>
          }
          @if (o.rate; as r) {
            <dt>Kurs waluty</dt>
            <dd>
              1 {{ r.from }} = {{ rate(r.rate) }} {{ r.to === 'PLN' ? 'zł' : r.to }}
              <span class="meta">{{ rateSources[r.source] }}</span>
            </dd>
          }
          @if (o.currency !== o.shown.currency) {
            <dt>Na rachunku</dt>
            <dd>{{ o.amount | money: 'sign' : o.currency }}</dd>
          }
          @if (o.purchase; as p) {
            <dt>Cena teraz</dt>
            <dd>
              {{ p.price | money: '' : o.resultCurrency }}
              <span class="meta">{{ p.priceDate | day }}</span>
            </dd>
            @if (p.quantity) {
              <dt>Warte dziś</dt>
              <dd>{{ p.value | money: '' : o.resultCurrency }}</dd>
            }
            @if (p.sold) {
              <dt>Już sprzedane</dt>
              <dd>
                {{ p.sold | qty }} szt.
                <span class="meta">wynik {{ p.soldResult | money: 'sign' : o.resultCurrency }}</span>
              </dd>
            }
          }
          @if (o.sale; as s) {
            <dt>Kosztowały</dt>
            <dd>{{ s.cost | money: '' : o.resultCurrency }}</dd>
            <dt>Dziś byłyby warte</dt>
            <dd>
              {{ s.now | money: '' : o.resultCurrency }}
              <span class="meta">{{ afterSale(s.difference) }}</span>
            </dd>
          }
          @if (o.payout; as d) {
            <dt>Pobrany podatek</dt>
            <dd>{{ d.tax | money: '' : o.shown.currency }}</dd>
            <dt>Na rachunek</dt>
            <dd>{{ d.net | money: '' : o.shown.currency }}</dd>
            <dt>Wszystkie wypłaty tej spółki</dt>
            <dd>
              {{ d.total | money: '' : d.totalCurrency }}
              <span class="meta">{{ payouts(d.count) }}, przed podatkiem</span>
            </dd>
          }
          <dt>Skąd</dt>
          <dd>{{ sources[o.source] }}</dd>
          @if (o.comment) {
            <dt>Opis</dt>
            <dd>{{ o.comment }}</dd>
          }
        </dl>

        @if (o.sale?.lots?.length) {
          <section>
            <h3>Z których zakupów</h3>
            <ul>
              @for (l of o.sale!.lots; track l.id) {
                <li>
                  <button uiButton="link" type="button" (click)="store.openOperation(l.id)">
                    {{ l.date | day }}
                  </button>
                  <span class="meta"
                    >{{ l.quantity | qty }} szt. za {{ l.cost | money: '' : o.resultCurrency }}</span
                  >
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
              >Zobacz {{ o.symbol }}</a
            >
          }
          @if (o.canChange) {
            @if (confirming()) {
              <button uiButton="danger" type="button" [busy]="form.busy()" (click)="remove(o)">
                Na pewno usuń
              </button>
            } @else {
              <button uiButton="secondary" type="button" (click)="confirming.set(true)">Usuń operację</button>
            }
          }
        </ui-actions>
      } @else {
        <ui-skeleton [block]="320" />
      }
    </ui-dialog>
  `,
  styles: `
    .head {
      display: flex;
      flex-direction: column;
      gap: 4px;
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
    return o ? `${OPERATION_NAMES[o.type]}${o.name ? `: ${o.name}` : ''}` : 'Operacja';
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
        label: 'Wynik sprzedaży',
        result: r.result,
        text,
        note: first ? `najstarsze sztuki trzymane ${lasting(first, o.date)}` : '',
      };
    }
    const left = o.purchase!.quantity;
    return {
      label: left ? 'Wynik tego zakupu do dziś' : 'Wynik tego zakupu, już sprzedanego',
      result: r.result,
      text,
      note: left
        ? `masz jeszcze ${quantity(left)} szt., ${plural(o.days, 'dzień', 'dni', 'dni')} od zakupu`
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
      { date: o.date, kind: o.type, text: `${OPERATION_NAMES[o.type]}: ${quantity(o.quantity ?? 0)} szt.` },
    ];
  });
  protected readonly price = computed(() => {
    const currency = this.o()?.resultCurrency ?? 'PLN';
    return (x: number) => money(x, { currency });
  });

  protected rate = (x: number) => x.toFixed(4).replace('.', ',');
  protected payouts = (n: number) => plural(n, 'wypłata', 'wypłaty', 'wypłat');
  protected afterSale(x: number) {
    if (Math.abs(x) < 0.5) return 'tyle samo co w dniu sprzedaży';
    return `${money(Math.abs(x), { digits: 0, currency: this.o()?.resultCurrency })} ${x > 0 ? 'więcej' : 'mniej'} niż dostane`;
  }

  protected async remove(o: OperationDetail) {
    if (!(await this.form.run(() => this.api.delete(`investments/operations/${o.id}`)))) return;
    this.store.openOperation(null);
    this.store.reload();
  }
}
