import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { today } from '../../core/today';
import { drawBars, type ShareAccounts, type ShareCard, ShareDialog } from '../../ui';
import { type WealthCardData, wealthView } from './share-wealth-model';

/** The share window of the change of net wealth in a year: own accounts unless all are switched on. */
@Component({
  selector: 'app-share-wealth',
  imports: [ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading"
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
export class ShareWealth {
  readonly open = model(false);
  readonly year = input.required<number>();
  protected readonly heading = tr('reports.shareWealthHeading');
  protected readonly accounts = signal<ShareAccounts>('own');
  protected readonly amounts = signal(false);
  private readonly today = today();

  private readonly answer = get<WealthCardData>(() =>
    this.open()
      ? {
          url: `reports/${this.year()}/wealth-card`,
          query: {
            day: this.today,
            all: this.accounts() === 'all' ? '1' : undefined,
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
    return d ? wealthView(d, this.today) : null;
  });
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    if (failed) return errorText(failed);
    return this.data() && !this.view() ? tr('reports.shareNoWealth') : '';
  });
  protected readonly card = computed((): ShareCard | null => {
    const view = this.view();
    return view
      ? {
          frame: view.frame,
          body: (pen) => drawBars(pen, view.bars),
          count: view.count,
          file: tr('reports.shareWealthFile', { year: this.year() }),
          alt: view.alt,
        }
      : null;
  });
}
