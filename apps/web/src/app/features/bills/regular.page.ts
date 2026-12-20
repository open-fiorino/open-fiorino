import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  sumOf,
  SortHead,
  Sort,
  Button,
  Card,
  DayPipe,
  Details,
  money,
  MoneyPipe,
  Pill,
  plural,
  Stat,
  Stats,
  Table,
} from '../../ui';
import { BillProposal } from './bill-proposal';
import { type BillView, cycleLabel } from './model';
import { BillsStore } from './store';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

/** Payments found on statements to confirm, then every regular one with what it costs a month and a year, the dearest first. */
@Component({
  selector: 'app-bills-regular',
  imports: [
    TranslocoPipe,
    BillProposal,
    Button,
    Card,
    DayPipe,
    Details,
    MoneyPipe,
    Pill,
    Stat,
    Stats,
    SortHead,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  templateUrl: './regular.page.html',
  styleUrl: './bills.css',
})
export class RegularPage {
  protected readonly sort = new Sort();
  protected readonly store = inject(BillsStore);
  protected readonly bills = computed(() =>
    [...(this.store.data()?.bills ?? [])].sort(
      (a, b) => Number(a.kind === 'income') - Number(b.kind === 'income') || b.yearly - a.yearly,
    ),
  );
  protected readonly count = (n: number) => plural(n, 'bills.paymentCount');
  protected readonly billsText = computed(() => {
    const t = this.store.data()?.totals;
    if (!t?.payments) return this.store.data()?.bills.length ? tr('bills.onlyIncomeListed') : '';
    return tr('bills.regularSummary', {
      count: plural(t.payments, 'bills.paymentCount'),
      monthly: money(t.monthly),
    });
  });

  /** With proposals above there is nothing to explain; without them, how a payment gets here. */
  protected readonly emptyText = computed(() => {
    if (!this.store.canWrite()) return tr('bills.emptyList');
    return this.store.data()?.proposals.length ? tr('bills.confirmHint') : tr('bills.emptyHint');
  });

  /** Income less payments. */
  protected readonly sums = computed(() => ({
    monthly: sumOf(this.bills(), this.signed),
    yearly: sumOf(this.bills(), (b) => (b.kind === 'income' ? b.yearly : -b.yearly)),
  }));
  protected readonly signed = (b: BillView) => (b.kind === 'income' ? b.monthly : -b.monthly);
  protected readonly cycle = (b: BillView) => cycleLabel(b.cycle).toLowerCase();
}
