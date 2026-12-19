import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
import {
  Button,
  Card,
  dayOfMonth,
  DayPipe,
  Details,
  Empty,
  Icon,
  money,
  MoneyPipe,
  Notice,
  type Option,
  PageHeader,
  Pill,
  plural,
  Segmented,
  Skeleton,
  Table,
  weekday,
  Facts,
} from '../../ui';
import { BufferCover } from '../envelopes/buffer-cover';
import type { Covered } from '../envelopes/model';
import { BillDialog } from './bill-dialog';
import { BillForm } from './bill-form';
import { BillProposal } from './bill-proposal';
import { type BillView, calendarDays, cycleLabel, type Overview, type Shortfall } from './model';
import { EventList } from './event-list';
import { PaymentCalendar } from './payment-calendar';

type View = 'kalendarz' | 'lista';
const VIEWS: Option<View>[] = [
  { value: 'kalendarz', label: 'Kalendarz' },
  { value: 'lista', label: 'Lista' },
];

@Component({
  selector: 'app-bills-page',
  imports: [
    Facts,
    BufferCover,
    BillDialog,
    BillForm,
    BillProposal,
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    EventList,
    Icon,
    MoneyPipe,
    Notice,
    PageHeader,
    PaymentCalendar,
    Pill,
    RouterLink,
    Segmented,
    Skeleton,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bills.page.html',
  styleUrl: './bills.page.css',
})
export class BillsPage {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly overview = get<Overview>(() => ({ url: 'bills' }));
  protected readonly accounts = get<{ id: number; name: string; level: string }[]>(() => ({
    url: 'bank/accounts',
  }));
  protected readonly categories = get<{ id: number; name: string }[]>(() => ({ url: 'bank/categories' }));

  private readonly state = urlState({ widok: 'kalendarz' });
  protected readonly views = VIEWS;
  protected readonly view = computed<View>(() => (this.state().widok === 'lista' ? 'lista' : 'kalendarz'));

  protected readonly data = computed(() => (this.overview.hasValue() ? this.overview.value() : undefined));
  protected readonly days = computed(() => {
    const d = this.data();
    return d ? calendarDays(d.from, d.to, d.events) : [];
  });
  protected readonly selected = linkedSignal(
    () => this.days().find((d) => d.events.length)?.date ?? this.days()[0]?.date ?? '',
  );
  protected readonly selectedDay = computed(() => this.days().find((d) => d.date === this.selected()));
  protected readonly byDate = computed(() => this.days().filter((d) => d.events.length));
  protected readonly empty = computed(() => {
    const d = this.data();
    return !!d && !d.bills.length && !d.proposals.length && !d.events.length;
  });
  protected readonly fullAccounts = computed(() =>
    (this.accounts.value() ?? []).filter((a) => a.level === 'full'),
  );
  protected readonly upcomingText = computed(() => {
    const u = this.data()?.totals.upcoming;
    if (!u?.count) return 'W ciągu 30 dni od jutra nic nie zejdzie z kont.';
    return `Zejdzie ${money(u.amount)} w ${plural(u.count, 'płatności', 'płatnościach', 'płatnościach')}`;
  });
  protected readonly billsText = computed(() => {
    const t = this.data()?.totals;
    if (!t?.payments) return this.data()?.bills.length ? 'Na liście są tylko wpływy.' : '';
    return `${plural(t.payments, 'płatność', 'płatności', 'płatności')}, średnio ${money(t.monthly)} miesięcznie`;
  });

  /** Shortfalls covered from the Buffer stay in view with "Cofnij" after the warning is gone. */
  protected readonly covers = signal<Record<string, Covered>>({});
  private readonly kept = signal<Shortfall[]>([]);
  protected readonly shortfalls = computed(() => {
    const now = this.data()?.warnings.envelopes ?? [];
    const key = (w: Shortfall) => w.envelopeId + w.date;
    return [...now, ...this.kept().filter((k) => !now.some((w) => key(w) === key(k)))];
  });
  protected readonly message = signal('');
  protected readonly adding = signal(false);
  protected readonly details = signal(false);
  protected readonly chosen = signal<BillView | null>(null);

  protected readonly errorText = errorText;
  protected readonly dayName = weekday;
  protected readonly dayOfMonth = dayOfMonth;
  protected readonly cycle = (b: BillView) => cycleLabel(b.cycle).toLowerCase();

  protected setView(v: View) {
    this.state.set({ widok: v });
  }

  protected open(b: BillView) {
    this.chosen.set(b);
    this.details.set(true);
  }

  protected refresh(message: string) {
    this.message.set(message);
    this.overview.reload();
  }

  protected setCover(w: Shortfall, c: Covered | null) {
    const key = w.envelopeId + w.date;
    this.covers.update(({ [key]: _, ...rest }) => (c ? { ...rest, [key]: c } : rest));
    this.kept.update((k) => [...k.filter((x) => x.envelopeId + x.date !== key), ...(c ? [w] : [])]);
  }
}
