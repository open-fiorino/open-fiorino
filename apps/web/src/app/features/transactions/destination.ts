import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { tr } from '../../core/i18n';
import { Icon, Mark } from '../../ui';
import { type CategoryLook, lookOf } from './look';

/** What a list needs to say where the money of a transaction went or came from. */
export interface Destined {
  amount: number;
  transfer: boolean;
  transferAccount?: string | null;
  category: string | null;
  look?: CategoryLook | null;
  splits?: { category: string }[];
}

/** "Na konto: Oszczędności", "Z konta: …", the category, the parts of a split, or "Bez kategorii". */
export function destinationText(t: Destined): string {
  if (t.transfer) {
    const account = t.transferAccount ?? tr('transactions.outsideAccount');
    return tr(t.amount < 0 ? 'transactions.toAccount' : 'transactions.fromAccount', { account });
  }
  if (t.splits?.length)
    return tr('transactions.splitInto', { splits: t.splits.map((s) => s.category).join(', ') });
  return t.category ?? tr('transactions.withoutCategory');
}

/** The category of a transaction with its icon and colour, or the account on the other side of a transfer. */
@Component({
  selector: 'app-destination',
  imports: [Icon, Mark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (tx().transfer) {
      <span class="transfer"><ui-icon name="swap" [size]="small() ? 14 : 16" />{{ text() }}</span>
    } @else {
      <ui-mark [icon]="look().icon" [color]="look().color" [small]="small()" /><span class="name">{{
        text()
      }}</span>
    }`,
  host: { '[class.small]': 'small()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      max-width: 100%;
      text-align: left;
    }
    :host(.small) {
      gap: 8px;
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .transfer {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-height: 32px;
      padding: 4px 10px 4px 8px;
      border-radius: var(--radius-xs);
      background: var(--sunk);
      font-size: var(--type-s);
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    :host(.small) .transfer {
      min-height: 24px;
      padding-block: 2px;
    }
  `,
})
export class Destination {
  readonly tx = input.required<Destined>();
  readonly small = input(false);
  protected readonly text = computed(() => destinationText(this.tx()));
  protected readonly look = computed(() => {
    const t = this.tx();
    if (t.splits?.length) return { icon: 'split' as const, color: null };
    return lookOf(t.category, t.look);
  });
}
