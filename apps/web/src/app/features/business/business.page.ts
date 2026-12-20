import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { errorText, get } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Sort,
  BarChart,
  Button,
  capital,
  Card,
  Choices,
  DayPipe,
  Details,
  Empty,
  Icon,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  type Option,
  shortMonth,
  Skeleton,
  Stat,
  SortHead,
  Table,
  Stats,
  Facts,
} from '../../ui';
import { BusinessForm } from './business-form';
import { LeaseForm } from './lease-form';
import { LeaseItem } from './lease-item';
import {
  type Business,
  type BusinessDetails,
  type BusinessList,
  dueName,
  inMonth,
  type Payment,
  paymentName,
  paymentNote,
  payoutBars,
  payoutText,
  shareHeading,
  taxLabel,
  vatLabel,
  zusLabel,
} from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

@Component({
  selector: 'app-business-page',
  imports: [
    Failure,
    Header,
    SortHead,
    TranslocoPipe,
    Facts,
    Stats,
    BarChart,
    BusinessForm,
    Button,
    Card,
    Choices,
    DayPipe,
    Details,
    Empty,
    Icon,
    LeaseForm,
    LeaseItem,
    Legend,
    MoneyPipe,
    Notice,
    RouterLink,
    Skeleton,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business.page.html',
  styleUrl: './business.page.css',
})
export class BusinessPage {
  protected readonly sort = new Sort('month');
  protected readonly list = get<BusinessList>(() => ({ url: 'businesses' }));
  private readonly state = urlState({ business: '' });

  protected readonly businesses = computed(() => this.list.value()?.businesses ?? []);
  protected readonly selected = computed<Business | undefined>(() => {
    const all = this.businesses();
    return all.find((b) => String(b.id) === this.state().business) ?? all[0];
  });
  protected readonly choices = computed<Option<number>[]>(() =>
    this.businesses().map((b) => ({ value: b.id, label: b.name, note: `${b.owner}, ${taxLabel(b)}` })),
  );

  protected readonly details = get<BusinessDetails>(() => {
    const b = this.selected();
    return b && { url: `businesses/${b.id}` };
  });
  protected readonly data = computed(() => {
    const d = this.details.hasValue() ? this.details.value() : undefined;
    return d && d.business.id === this.selected()?.id ? d : undefined;
  });
  protected readonly full = computed(() => this.data()?.full ?? null);
  protected readonly taxes = computed(() => (this.full()?.payments ?? []).filter((p) => p.kind !== 'lease'));
  protected readonly dueTotal = computed(() =>
    money((this.full()?.payments ?? []).reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100),
  );
  protected readonly payoutLine = computed(() => {
    const d = this.data();
    const safe = d?.full?.safe;
    return d && safe !== null && safe !== undefined ? payoutText(d.payout, safe, d.month) : '';
  });
  protected readonly payoutTone = computed(() => {
    const d = this.data();
    const safe = d?.full?.safe ?? 0;
    return safe < 0 ? 'err' : d?.payout ? 'ok' : 'none';
  });
  protected readonly history = computed(() => {
    const d = this.data();
    const h = d?.full?.history;
    if (!d || !h || h.months.every((m) => m.revenue === null)) return null;
    return { ...h, bars: payoutBars(h, d.month), heading: shareHeading(h) };
  });
  protected readonly historyLegend: LegendItem[] = [
    { kind: 'outline', label: tr('business.netIncome') },
    { kind: 'bar', label: tr('business.payoutHome') },
    { kind: 'hatched', label: tr('business.monthInProgress') },
  ];
  protected readonly longMonth = longMonth;
  protected readonly year = computed(() => this.data()?.month.slice(0, 4) ?? '');

  protected readonly message = signal('');
  protected readonly editing = signal(false);
  protected readonly adding = signal(false);
  protected readonly addingLease = signal(false);

  protected readonly errorText = errorText;
  protected readonly capital = capital;
  protected readonly taxLabel = taxLabel;
  protected readonly zusLabel = zusLabel;
  protected readonly vatLabel = vatLabel;
  protected readonly inMonth = inMonth;
  protected readonly dueName = dueName;
  protected readonly paymentName = paymentName;
  protected readonly paymentNote = paymentNote;
  protected readonly shortMonth = shortMonth;
  protected readonly day = (p: Payment) => Number(p.date.slice(8, 10));

  protected choose(id: number) {
    this.message.set('');
    this.state.set({ business: String(id) });
  }

  protected refresh(message: string) {
    this.message.set(message);
    this.list.reload();
    this.details.reload();
  }

  protected added(e: { id: number; message: string }) {
    this.state.set({ business: String(e.id) });
    this.refresh(e.message);
  }

  protected removed(message: string) {
    this.state.set({ business: '' });
    this.refresh(message);
  }
}
