import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { urlState } from '../../core/url-state';
import {
  Button,
  Card,
  dayOfMonth,
  money,
  MoneyPipe,
  type Option,
  plural,
  Segmented,
  weekday,
  Icon,
} from '../../ui';
import { BufferCover } from '../envelopes/buffer-cover';
import type { Covered } from '../envelopes/model';
import { BalanceForecast } from './balance-forecast';
import { EventList } from './event-list';
import { calendarDays, type Shortfall } from './model';
import { PaymentCalendar } from './payment-calendar';
import { BillsStore } from './store';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

type View = 'calendar' | 'list';
const VIEWS: Option<View>[] = [
  { value: 'calendar', label: tr('common.calendar') },
  { value: 'list', label: tr('common.list') },
];

/** What leaves the accounts in the next 30 days, what needs a look and whether the money will be enough. */
@Component({
  selector: 'app-bills-calendar',
  imports: [
    Icon,
    BalanceForecast,
    TranslocoPipe,
    BufferCover,
    Button,
    Card,
    EventList,
    MoneyPipe,
    PaymentCalendar,
    RouterLink,
    Segmented,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  templateUrl: './calendar.page.html',
  styleUrl: './bills.css',
})
export class CalendarPage {
  protected readonly store = inject(BillsStore);
  private readonly state = urlState({ view: 'calendar' });
  protected readonly views = VIEWS;
  protected readonly view = computed<View>(() => (this.state().view === 'list' ? 'list' : 'calendar'));

  protected readonly days = computed(() => {
    const d = this.store.data();
    return d ? calendarDays(d.from, d.to, d.events) : [];
  });
  protected readonly selected = linkedSignal(
    () => this.days().find((d) => d.events.length)?.date ?? this.days()[0]?.date ?? '',
  );
  protected readonly selectedDay = computed(() => this.days().find((d) => d.date === this.selected()));
  protected readonly byDate = computed(() => this.days().filter((d) => d.events.length));
  protected readonly upcomingText = computed(() => {
    const u = this.store.data()?.totals.upcoming;
    if (!u?.count) return tr('bills.nothingIn30Days');
    return tr('bills.leavesIn30Days', {
      amount: money(u.amount),
      count: plural(u.count, 'bills.paymentsLocative'),
    });
  });
  /** Shortfalls covered from the Buffer stay in view with "Undo" after the warning is gone. */
  protected readonly covers = signal<Record<string, Covered>>({});
  private readonly kept = signal<Shortfall[]>([]);
  protected readonly shortfalls = computed(() => {
    const now = this.store.data()?.warnings.envelopes ?? [];
    const key = (w: Shortfall) => w.envelopeId + w.date;
    return [...now, ...this.kept().filter((k) => !now.some((w) => key(w) === key(k)))];
  });
  protected readonly proposalText = (n: number) =>
    tr('bills.proposalsFound', { count: plural(n, 'bills.proposalCount') });
  protected readonly dayName = weekday;
  protected readonly dayOfMonth = dayOfMonth;

  protected setView(v: View) {
    this.state.set({ view: v });
  }

  protected setCover(w: Shortfall, c: Covered | null) {
    const key = w.envelopeId + w.date;
    this.covers.update(({ [key]: _, ...rest }) => (c ? { ...rest, [key]: c } : rest));
    this.kept.update((k) => [...k.filter((x) => x.envelopeId + x.date !== key), ...(c ? [w] : [])]);
  }
}
