import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MoneyPipe } from './format';
import { Pill } from './pill';

/** An amount in its own currency; in another currency than zloty also in zloty, or a mark that the rate is missing. */
@Component({
  selector: 'ui-amount',
  imports: [MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<strong class="num">{{ amount() | money: (sign() ? 'sign' : '') : currency() }}</strong>
    @if (currency() !== 'PLN') {
      @if (pln() !== null) {
        <span class="pln num">{{ pln() | money: (sign() ? 'sign' : '') }}</span>
      } @else {
        <ui-pill kind="warn">bez kursu NBP</ui-pill>
      }
    }`,
  styles: `
    :host {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      white-space: nowrap;
    }
    .pln {
      color: var(--text-2);
      font-size: var(--type-s);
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
export const duplicatesText = (n: number) =>
  `Sumy pomijają możliwe duplikaty (${n}), dopóki w transakcji nie zapadnie decyzja: „Usuń duplikat” albo „To osobna transakcja”.`;

export const noRateText = (n: number) =>
  `Sumy w złotych pomijają transakcje bez kursu NBP (${n}), dopóki kurs się nie pobierze.`;
