import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { errorText, get } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  Icon,
  longMonth,
  Meter,
  money,
  month,
  MoneyPipe,
  Notice,
  PageHeader,
  PercentPipe,
  Pill,
  plural,
  Stat,
  TimeChart,
} from '../../ui';
import { type Dashboard, today, todos, weekday } from './model';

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
    Stat,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.css',
})
export class DashboardPage {
  private readonly auth = inject(Auth);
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
