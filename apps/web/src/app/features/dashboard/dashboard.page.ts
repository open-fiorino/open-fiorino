import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { Auth } from '../../core/auth';
import { type FeatureId, Features } from '../../core/features';
import { get } from '../../core/api';
import { urlState } from '../../core/url-state';
import {
  Amount,
  Button,
  Card,
  DayPipe,
  Empty,
  Icon,
  type IconName,
  Packed,
  Skeleton,
  weekday,
} from '../../ui';
import { today } from '../../core/today';
import { DashboardArrange } from './arrange';
import { AccountsCard } from './accounts-card';
import { AheadCard } from './ahead-card';
import { ChangesCard } from './changes-card';
import { PortfolioCard } from './portfolio-card';
import { SpendCard } from './spend-card';
import { SplitCard } from './split-card';
import { TodoCard } from './todo-card';
import { arrange, CARDS, changes, type Dashboard, wide } from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import { Destination } from '../transactions/destination';
import { Phone } from '../../shell/phone';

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
    AccountsCard,
    AheadCard,
    ChangesCard,
    PortfolioCard,
    SpendCard,
    SplitCard,
    TodoCard,
    Failure,
    Header,
    HeaderAction,
    TranslocoPipe,
    Amount,
    Button,
    DashboardArrange,
    Card,
    DayPipe,
    Destination,
    Empty,
    Icon,
    Packed,
    RouterLink,
    Skeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.css',
})
export class DashboardPage {
  private readonly auth = inject(Auth);
  protected readonly canImport = this.auth.canImport;
  protected readonly features = inject(Features);
  private readonly day = today();
  protected readonly abs = Math.abs;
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
  protected readonly changes = computed(() => {
    const d = this.d();
    return d ? changes(d, (f) => this.features.on(f)) : [];
  });
  private readonly phone = inject(Phone);
  /**
   * The cards to show, in the person's order, without those of switched off pillars and those with nothing to say;
   * on a computer the side column follows the main card.
   */
  protected readonly shownCards = computed(() => {
    const ids = arrange(CARDS, this.features.layout()?.dashboard ?? null)
      .filter((p) => p.shown && this.features.on(p.card.feature))
      .map((p) => p.card.id)
      .filter((id) =>
        id === 'ahead'
          ? (this.features.bills() || this.features.on('loans')) && this.d()?.ahead.next.length
          : id === 'changes'
            ? this.changes().length
            : id === 'portfolio'
              ? this.d()?.investments
              : true,
      );
    return this.phone.on() ? ids : wide(ids);
  });

  /** Nothing brought in yet: one card says where to start instead of empty ones. */
  protected readonly fresh = computed(() => {
    const d = this.d();
    return !!d && !d.accounts.count && !d.loans && !d.budget.envelopes.length && !d.recent.length;
  });
  protected readonly starts = computed(() =>
    STARTS.filter((s) => this.features.on(s.feature)).map((s) =>
      s.feature === 'saving' && !this.features.budgeting()
        ? { ...s, text: tr('dashboard.startBankPlain') }
        : s,
    ),
  );
}
