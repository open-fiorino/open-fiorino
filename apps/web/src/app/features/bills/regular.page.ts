import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button, Card, DayPipe, Details, money, MoneyPipe, Pill, plural, Stat, Stats, Table } from '../../ui';
import { type BillView, cycleLabel } from './model';
import { BillsStore } from './store';

/** Every regular payment with what it costs a month and a year, the dearest first. */
@Component({
  selector: 'app-bills-regular',
  imports: [Button, Card, DayPipe, Details, MoneyPipe, Pill, Stat, Stats, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regular.page.html',
  styleUrl: './bills.css',
})
export class RegularPage {
  protected readonly store = inject(BillsStore);
  protected readonly bills = computed(() =>
    [...(this.store.data()?.bills ?? [])].sort(
      (a, b) => Number(a.kind === 'income') - Number(b.kind === 'income') || b.yearly - a.yearly,
    ),
  );
  protected readonly count = (n: number) => plural(n, 'płatność', 'płatności', 'płatności');
  protected readonly billsText = computed(() => {
    const t = this.store.data()?.totals;
    if (!t?.payments) return this.store.data()?.bills.length ? 'Na liście są tylko wpływy.' : '';
    return `${plural(t.payments, 'płatność', 'płatności', 'płatności')}, średnio ${money(t.monthly)} miesięcznie`;
  });

  protected readonly cycle = (b: BillView) => cycleLabel(b.cycle).toLowerCase();
}
