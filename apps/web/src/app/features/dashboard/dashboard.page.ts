import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { Auth } from '../../core/auth';
import { type FeatureId, Features } from '../../core/features';
import { BadgeNews } from '../badges/news-card';
import { featuresOf } from '../../shell/nav';
import { type DueReminder, Reminders } from '../../core/reminders';
import { Api, errorText, get } from '../../core/api';
import { urlState } from '../../core/url-state';
import { enabled, ratioName } from '../savings/model';
import {
  Amount,
  Button,
  Card,
  DayPipe,
  Details,
  Donut,
  duplicatesText,
  Empty,
  Icon,
  type IconName,
  longMonth,
  Meter,
  money,
  MoneyPipe,
  month,
  noRateText,
  Notice,
  Packed,
  PercentPipe,
  Pill,
  plural,
  Skeleton,
  Stat,
  TimeChart,
  weekday,
  Stats,
} from '../../ui';
import { today } from '../../core/today';
import { BufferCover } from '../envelopes/buffer-cover';
import type { Covered } from '../envelopes/model';
import { DashboardArrange } from './arrange';
import { arrange, CARDS, type Dashboard, todos } from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

const STARTS: {
  icon: IconName;
  title: string;
  text: string;
  action: string;
  link: string;
  feature: FeatureId;
}[] = [
  {
    icon: 'results',
    title: tr('dashboard.startInvestments'),
    text: tr('dashboard.startInvestmentsText'),
    action: tr('dashboard.uploadBrokerFile'),
    link: '/import',
    feature: 'investing',
  },
  {
    icon: 'receipt',
    title: tr('dashboard.startBank'),
    text: tr('dashboard.startBankText'),
    action: tr('common.uploadStatement'),
    link: '/import',
    feature: 'saving',
  },
  {
    icon: 'loans',
    title: tr('common.loan'),
    text: tr('dashboard.startLoanText'),
    action: tr('common.addLoan'),
    link: '/loans/new',
    feature: 'loans',
  },
];

@Component({
  selector: 'app-dashboard-page',
  imports: [
    BadgeNews,
    Failure,
    Header,
    HeaderAction,
    TranslocoPipe,
    Stats,
    BufferCover,
    Amount,
    Button,
    DashboardArrange,
    Card,
    DayPipe,
    Details,
    Donut,
    Empty,
    Icon,
    Meter,
    MoneyPipe,
    Notice,
    Packed,
    PercentPipe,
    Pill,
    RouterLink,
    Skeleton,
    Stat,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.css',
})
export class DashboardPage {
  private readonly auth = inject(Auth);
  protected readonly canWrite = this.auth.canWrite;
  protected readonly canImport = this.auth.canImport;
  private readonly api = inject(Api);
  protected readonly features = inject(Features);
  private readonly day = today();
  protected readonly errorText = errorText;
  protected readonly noRateText = noRateText;
  protected readonly duplicatesText = duplicatesText;
  protected readonly data = get<Dashboard>(() => ({ url: 'dashboard', query: { day: this.day } }));
  /** Waits for the layout too, so cards of switched off pillars never flash. */
  protected readonly d = computed(() =>
    this.data.hasValue() && this.features.layout() ? this.data.value() : undefined,
  );
  protected readonly greeting = computed(() => {
    const name = this.auth.user()?.name;
    return name ? tr('dashboard.greeting', { name }) : tr('dashboard.greetingPlain');
  });
  protected readonly date = weekday(this.day);
  protected readonly todos = computed(() => {
    const d = this.d();
    return d ? todos(d).filter((t) => featuresOf(t.link).every((f) => this.features.on(f))) : [];
  });
  private readonly view = urlState({ customize: '' });
  protected readonly customizing = computed(() => this.view().customize === '1');
  private readonly customizeButton = viewChild('customizeButton', { read: ElementRef });
  protected customize(on: boolean) {
    this.view.set({ customize: on ? '1' : '' });
  }
  protected closeCustomize() {
    this.customize(false);
    (this.customizeButton()?.nativeElement as HTMLElement | undefined)?.focus();
  }
  /** The cards to show, in the person's order, without those of switched off pillars. */
  protected readonly shownCards = computed(() =>
    arrange(CARDS, this.features.layout()?.dashboard ?? null)
      .filter((p) => p.shown && this.features.on(p.card.feature))
      .map((p) => p.card.id),
  );
  protected readonly debt = computed(
    () => (this.d()?.loans ?? []).reduce((s, l) => s + Math.round(l.balance * 100), 0) / 100,
  );
  protected readonly bankAccounts = computed(() =>
    (this.d()?.accounts ?? []).filter((a) => a.kind === 'bank'),
  );
  protected readonly brokerAccounts = computed(() =>
    (this.d()?.accounts ?? []).filter((a) => a.kind === 'broker'),
  );

  /** Nothing brought in yet: one card says where to start instead of six empty ones. */
  protected readonly fresh = computed(() => {
    const d = this.d();
    return !!d && !d.accounts.length && !d.loans.length && !d.budget.envelopes && !d.recent.length;
  });
  protected readonly starts = computed(() => STARTS.filter((s) => this.features.on(s.feature)));

  protected readonly methodNames = computed(() => {
    const m = this.d()?.methods;
    return m ? enabled({ budget: m.budget, ...m.addOns }) : [];
  });
  protected readonly ratioName = ratioName;
  /** Needs, wants and saved against the plan, each as a share of its own plan. */
  protected readonly splitRows = computed(() => {
    const s = this.d()?.methods.split;
    if (!s) return [];
    const row = (name: string, actual: number, plan: number, saving = false) => ({
      name,
      actual,
      plan,
      share: plan > 0 ? actual / plan : actual > 0 ? 1 : 0,
      bad: saving ? actual < plan : actual > plan,
      saving,
    });
    return [
      row(tr('common.needs'), s.needs, s.plan.needs),
      row(tr('common.wants'), s.wants, s.plan.wants),
      row(tr('common.saved'), s.saved, s.plan.saved, true),
    ];
  });
  protected readonly savedShare = computed(() => {
    const s = this.d()?.methods.split;
    return s && s.income > 0 ? s.saved / s.income : null;
  });

  protected readonly marking = signal('');
  protected readonly markError = signal('');
  /** Ticks off a reminder of "Pay yourself first" or the 52 weeks. */
  protected async markDone(kind: 'payFirst' | 'week52') {
    const m = this.d()?.methods;
    if (!m) return;
    this.marking.set(kind);
    this.markError.set('');
    try {
      if (kind === 'payFirst')
        await this.api.post('savings/pay-first', { month: m.payFirst!.month, done: true });
      else await this.api.post('savings/week52', { week: m.week52!.week, done: true });
      this.data.reload();
    } catch (e) {
      this.markError.set(errorText(e));
    }
    this.marking.set('');
  }

  protected readonly reminders = inject(Reminders);
  protected readonly due = computed(() => this.reminders.state()?.due ?? []);
  protected readonly todoCount = computed(() => this.todos().length);
  protected readonly remindError = signal('');
  /** `key:snooze` or `key:close` while it is being saved. */
  protected readonly acting = signal('');
  protected readonly covered = signal<Covered | null>(null);
  protected async remind(r: DueReminder, what: 'snooze' | 'close') {
    this.acting.set(`${r.key}:${what}`);
    this.remindError.set('');
    try {
      await (what === 'snooze' ? this.reminders.snooze(r.key) : this.reminders.close(r.key));
    } catch (e) {
      this.remindError.set(errorText(e));
    }
    this.acting.set('');
  }

  protected readonly longMonth = longMonth;
  protected readonly month = month;
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly signed = (x: number) => money(x, { digits: 0, sign: true });
  protected readonly days = (n: number) => plural(n, 'common.dayCount');
  protected readonly installments = (n: number) => plural(n, 'dashboard.installmentCount');
  protected readonly envelopes = (n: number) => plural(n, 'dashboard.envelopeCount');

  protected pace(state: Dashboard['budget']['state']) {
    return {
      ok: { tone: 'dark' as const, pill: 'ok' as const, label: tr('dashboard.onPace') },
      fast: { tone: 'warn' as const, pill: 'warn' as const, label: tr('dashboard.tooFast') },
      over: { tone: 'err' as const, pill: 'err' as const, label: tr('dashboard.over') },
    }[state];
  }
}
