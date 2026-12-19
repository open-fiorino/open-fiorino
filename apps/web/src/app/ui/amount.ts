import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MoneyPipe } from './format';
import { Pill } from './pill';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../core/i18n';

/** An amount in its own currency, with a mark when its rate to zloty is missing. The zloty go elsewhere: one number in a cell. */
@Component({
  selector: 'ui-amount',
  imports: [TranslocoPipe, MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<strong class="num">{{ amount() | money: (sign() ? 'sign' : '') : currency() }}</strong>
    @if (currency() !== 'PLN' && pln() === null) {
      <ui-pill kind="warn">{{ 'ui.noNbpRate' | transloco }}</ui-pill>
    }`,
  styles: `
    :host {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      white-space: nowrap;
    }
  `,
})
export class Amount {
  readonly amount = input.required<number>();
  readonly currency = input('PLN');
  /** The amount in zloty; null when the rate is not known. */
  readonly pln = input<number | null>(null);
  readonly sign = input(true);
}

/** Why some amounts are missing from a sum in zloty. */
/** Why the sums leave out possible duplicates, and how to bring them back. */
export const duplicatesText = (n: number) => tr('ui.skipsDuplicates', { n });

export const noRateText = (n: number) => tr('ui.skipsNoRate', { n });
