import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { Api, errorText, get } from '../../core/api';
import { enabled, ratioName } from '../savings/model';
import {
  type IconName,
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  Icon,
  longMonth,
  Meter,
  money,
  MoneyPipe,
  month,
  Notice,
  PageHeader,
  PercentPipe,
  Pill,
  plural,
  Skeleton,
  Stat,
  TimeChart,
} from '../../ui';
import { type Dashboard, today, todos, weekday } from './model';

const STARTS: { icon: IconName; title: string; text: string; action: string; link: string }[] = [
  {
    icon: 'chart',
    title: 'Inwestycje z XTB',
    text: 'Wykres zysku i straty dzień po dniu, od pierwszego zakupu.',
    action: 'Wgraj plik XTB',
    link: '/import',
  },
  {
    icon: 'receipt',
    title: 'Wydatki z banku',
    text: 'Wyciąg z podziałem na kategorie i koperty z planem na miesiąc.',
    action: 'Wgraj wyciąg',
    link: '/import',
  },
  {
    icon: 'home',
    title: 'Kredyt',
    text: 'Ile zostało do spłaty i co da nadpłata.',
    action: 'Dodaj kredyt',
    link: '/kredyty/nowy',
  },
];

@Component({
  selector: 'app-dashboard-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    Icon,
    Meter,
    MoneyPipe,
    Notice,
    PageHeader,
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
  private readonly api = inject(Api);
  private readonly day = today();
  protected readonly errorText = errorText;
  protected readonly data = get<Dashboard>(() => ({ url: 'dashboard', query: { day: this.day } }));
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  protected readonly greeting = computed(() => {
    const name = this.auth.user()?.name;
    return name ? `Dzień dobry, ${name}` : 'Dzień dobry';
  });
  protected readonly date = weekday(this.day);
  protected readonly todos = computed(() => {
    const d = this.d();
    return d ? todos(d) : [];
  });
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
  protected readonly starts = STARTS;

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
      row('Potrzeby', s.needs, s.plan.needs),
      row('Zachcianki', s.wants, s.plan.wants),
      row('Odłożone', s.saved, s.plan.saved, true),
    ];
  });
  protected readonly savedShare = computed(() => {
    const s = this.d()?.methods.split;
    return s && s.income > 0 ? s.saved / s.income : null;
  });

  protected readonly marking = signal('');
  protected readonly markError = signal('');
  /** Ticks off a reminder of "Najpierw odłóż" or the 52 weeks. */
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

  protected readonly longMonth = longMonth;
  protected readonly month = month;
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly signed = (x: number) => money(x, { digits: 0, sign: true });
  protected readonly days = (n: number) => plural(n, 'dzień', 'dni', 'dni');
  protected readonly installments = (n: number) => plural(n, 'rata', 'raty', 'rat');
  protected readonly envelopes = (n: number) => plural(n, 'koperta', 'koperty', 'kopert');

  protected pace(state: Dashboard['budget']['state']) {
    return {
      ok: { tone: 'dark' as const, pill: 'ok' as const, label: 'W tempie' },
      fast: { tone: 'warn' as const, pill: 'warn' as const, label: 'Za szybko' },
      over: { tone: 'err' as const, pill: 'err' as const, label: 'Ponad plan' },
    }[state];
  }
}
