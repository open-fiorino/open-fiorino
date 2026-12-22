import { ChangeDetectionStrategy, Component, computed, inject, input, model, signal } from '@angular/core';
import { errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { today } from '../../core/today';
import {
  drawBars,
  drawLines,
  type ShareAccounts,
  type ShareCard,
  ShareDialog,
  type ShareChoice,
} from '../../ui';
import { ticker } from './model';
import {
  type CardView,
  type PortfolioCardData,
  portfolioView,
  type PurchaseCardData,
  purchaseView,
  type YearCardData,
  yearView,
} from './share-cards-model';
import { InvestmentsStore } from './store';

const cardOf = (view: CardView, file: string): ShareCard => ({
  frame: view.frame,
  body: (pen) => drawLines(pen, view.chart),
  count: view.count,
  file,
  alt: view.alt,
});

/** The share window of how the portfolio went: own accounts unless all are switched on, the market on demand. */
@Component({
  selector: 'app-share-portfolio',
  imports: [ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading"
      [(open)]="open"
      [card]="card()"
      [choice]="choice()"
      [(chosen)]="market"
      [offerAll]="offerAll()"
      [(accounts)]="accounts"
      [sharedOnly]="data()?.covers === 'shared'"
      [offerAmounts]="true"
      [(amounts)]="amounts"
      [remark]="remark()"
      [empty]="empty()"
    />
  `,
})
export class SharePortfolio {
  readonly open = model(false);
  /** First day of the range of the chart; the whole history without it. */
  readonly since = input<string | undefined>(undefined);
  private readonly store = inject(InvestmentsStore);
  protected readonly heading = tr('investments.sharePortfolioHeading');
  protected readonly market = signal('hide');
  protected readonly accounts = signal<ShareAccounts>('own');
  protected readonly amounts = signal(false);

  private readonly answer = get<PortfolioCardData>(() =>
    this.open()
      ? {
          url: 'investments/series/card',
          query: {
            all: this.accounts() === 'all' ? '1' : undefined,
            type: this.store.type() ?? undefined,
            since: this.since(),
            amounts: this.amounts() ? '1' : undefined,
          },
        }
      : undefined,
  );
  protected readonly data = computed(() => (this.answer.hasValue() ? this.answer.value() : undefined));
  protected readonly offerAll = computed(() => {
    const d = this.data();
    return !!d && (d.more || d.covers === 'all');
  });
  private readonly quoted = computed(() => this.data()?.market?.rate != null);
  protected readonly choice = computed<ShareChoice | null>(() =>
    this.quoted()
      ? {
          label: tr('investments.shareMarket'),
          options: [
            { value: 'hide', label: tr('investments.shareMarketHide') },
            { value: 'show', label: tr('investments.shareMarketShow') },
          ],
        }
      : null,
  );
  protected readonly remark = computed(() => {
    const m = this.data()?.market;
    return m && !this.quoted() ? tr('investments.shareMarketPending', { symbol: ticker(m.symbol) }) : '';
  });
  private readonly view = computed(() => {
    const d = this.data();
    return d ? portfolioView(d, { market: this.market() === 'show', today: today() }) : null;
  });
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    if (failed) return errorText(failed);
    return this.data() && !this.view() ? tr('investments.shareNoHistory') : '';
  });
  protected readonly card = computed(() => {
    const view = this.view();
    return view ? cardOf(view, tr('investments.sharePortfolioFile')) : null;
  });
}

/** The share window of one purchase. */
@Component({
  selector: 'app-share-purchase',
  imports: [ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading"
      [(open)]="open"
      [card]="card()"
      [offerAmounts]="true"
      [(amounts)]="amounts"
      [empty]="empty()"
    />
  `,
})
export class SharePurchase {
  readonly open = model(false);
  readonly operation = input.required<number>();
  private readonly store = inject(InvestmentsStore);
  protected readonly heading = tr('investments.sharePurchaseHeading');
  protected readonly amounts = signal(false);

  private readonly answer = get<PurchaseCardData>(() =>
    this.open()
      ? {
          url: `investments/operations/${this.operation()}/card`,
          query: { money: this.store.money(), amounts: this.amounts() ? '1' : undefined },
        }
      : undefined,
  );
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    return failed ? errorText(failed) : '';
  });
  protected readonly card = computed(() => {
    if (!this.answer.hasValue()) return null;
    const d = this.answer.value();
    return d ? cardOf(purchaseView(d), tr('investments.sharePurchaseFile')) : null;
  });
}

/** The share window of one year of the portfolio: own accounts unless all are switched on. */
@Component({
  selector: 'app-share-year',
  imports: [ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading()"
      [(open)]="open"
      [card]="card()"
      [offerAll]="offerAll()"
      [(accounts)]="accounts"
      [sharedOnly]="data()?.covers === 'shared'"
      [offerAmounts]="true"
      [(amounts)]="amounts"
      [empty]="empty()"
    />
  `,
})
export class ShareYear {
  readonly open = model(false);
  readonly year = input.required<string>();
  private readonly store = inject(InvestmentsStore);
  protected readonly heading = computed(() => tr('investments.shareYearHeading', { year: this.year() }));
  protected readonly accounts = signal<ShareAccounts>('own');
  protected readonly amounts = signal(false);

  private readonly answer = get<YearCardData>(() =>
    this.open()
      ? {
          url: 'investments/series/year-card',
          query: {
            year: this.year(),
            all: this.accounts() === 'all' ? '1' : undefined,
            type: this.store.type() ?? undefined,
            money: this.store.money(),
            amounts: this.amounts() ? '1' : undefined,
          },
        }
      : undefined,
  );
  protected readonly data = computed(() => (this.answer.hasValue() ? this.answer.value() : undefined));
  protected readonly offerAll = computed(() => {
    const d = this.data();
    return !!d && (d.more || d.covers === 'all');
  });
  private readonly view = computed(() => {
    const d = this.data();
    return d ? yearView(d, today()) : null;
  });
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    if (failed) return errorText(failed);
    return this.data() && !this.view() ? tr('investments.shareNoYear') : '';
  });
  protected readonly card = computed((): ShareCard | null => {
    const view = this.view();
    return view
      ? {
          frame: view.frame,
          body: (pen) => drawBars(pen, view.bars),
          count: view.count,
          file: tr('investments.shareYearFile', { year: this.year() }),
          alt: view.alt,
        }
      : null;
  });
}
