import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { urlState } from '../../core/url-state';
import {
  Sort,
  BarChart,
  Button,
  Card,
  CompareBars,
  DayPipe,
  Details,
  Empty,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  type Option,
  percent,
  PercentPipe,
  plural,
  Segmented,
  ShareButton,
  Skeleton,
  Stat,
  SortHead,
  Table,
  TimeChart,
  Stats,
  Field,
  UiInput,
  Check,
  dayMonth,
} from '../../ui';
import { today } from '../../core/today';
import {
  categoryRows,
  flowBars,
  growthBars,
  loanBars,
  monthRange,
  type NetPoint,
  type Report,
  shareBars,
  skippedText,
  type Tab,
  tabOf,
  tabsOf,
} from './model';
import { RunwayCard } from './runway-card';
import { ShareWealth } from './share-wealth';
import { ratioName } from '../savings/model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

/** Stands among the years for the last 12 months. */
const ROLLING = 0;

@Component({
  selector: 'app-reports-page',
  imports: [
    Field,
    FormsModule,
    UiInput,
    Failure,
    Header,
    HeaderAction,
    SortHead,
    TranslocoPipe,
    Stats,
    BarChart,
    Button,
    Card,
    CompareBars,
    DayPipe,
    Details,
    Empty,
    Legend,
    MoneyPipe,
    Notice,
    PercentPipe,
    RouterLink,
    RunwayCard,
    Segmented,
    ShareButton,
    ShareWealth,
    Skeleton,
    Stat,
    Table,
    TimeChart,
    Check,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reports.page.html',
  styleUrl: './reports.page.css',
})
export class ReportsPage {
  protected readonly wealthSort = new Sort('date');
  protected readonly netSort = new Sort('date');
  protected readonly flowSort = new Sort('month');
  protected readonly categorySort = new Sort();
  protected readonly loanSort = new Sort('year');
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  protected readonly sharing = signal(false);
  private readonly today = today();
  private readonly view = urlState({ year: '', view: 'wealth', range: '', things: '' });
  protected readonly year = computed(() => {
    const asked = Number(this.view().year);
    const now = Number(this.today.slice(0, 4));
    return Number.isInteger(asked) && asked >= 2000 && asked <= now ? asked : now;
  });
  protected readonly data = get<Report>(() => ({
    url: `reports/${this.year()}`,
    query: { day: this.today },
  }));
  protected readonly r = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  private readonly features = inject(Features);
  /** The method the report was counted with; the one of the menu until it comes. */
  private readonly budgeting = computed(() => {
    const budget = this.r()?.method.budget;
    return budget ? budget !== 'none' : this.features.budgeting();
  });
  protected readonly tabs = computed(() => tabsOf(this.budgeting()));
  protected readonly tab = computed<Tab>(() => tabOf(this.view().view, this.budgeting()));
  /** Nothing was ever there, so a line at zero would only look like a result. */
  protected readonly noWealth = computed(() => {
    const net = this.r()?.net;
    return !!net && !net.missing.length && net.points.every((p) => !p.total && !p.investments && !p.things);
  });
  private readonly years = linkedSignal<number[] | undefined, number[]>({
    source: () => this.r()?.years,
    computation: (now, before) => now ?? before?.value ?? [],
  });
  protected readonly yearOptions = computed<Option<number>[]>(() => [
    ...(this.tab() === 'flow' ? [{ value: ROLLING, label: tr('reports.lastTwelve') }] : []),
    ...this.years().map((y) => ({
      value: y,
      label: y === Number(this.today.slice(0, 4)) ? tr('reports.yearToDate', { year: y }) : String(y),
    })),
  ]);
  protected readonly csvUrl = computed(
    () =>
      `/api/reports/${this.year()}/csv?tab=${this.tab()}&day=${this.today}${this.rolling() ? '&range=12m' : ''}`,
  );
  /** Income and spending may also show the last 12 months; the other reports tell of a year. */
  protected readonly rolling = computed(
    () =>
      this.tab() === 'flow' && this.view().range === '12m' && this.year() === Number(this.today.slice(0, 4)),
  );
  protected readonly flow = computed(() => (this.rolling() ? this.r()?.rolling : null) ?? this.r()!.flow);
  protected readonly period = computed(() =>
    this.rolling() ? tr('reports.inLastTwelve') : tr('reports.inYear', { year: this.year() }),
  );

  protected readonly longMonth = longMonth;
  protected readonly dayMonth = dayMonth;
  protected readonly monthRange = monthRange;
  protected readonly plural = plural;
  protected readonly zl = (x: number) => money(x, { digits: 0 });
  protected readonly pct = (x: number) => percent(x, { digits: 0 });
  protected readonly rollingYear = ROLLING;
  protected readonly ratioName = ratioName;
  /** The year under 50/30/20: plan and actual share of the income for each part. */
  protected readonly splitRows = computed(() => {
    const s = this.r()?.method.split;
    if (!s) return [];
    const of = (x: number) => (s.income > 0 ? x / s.income : null);
    const saved = (100 - s.ratio.needs - s.ratio.wants) / 100;
    return [
      {
        name: tr('common.needs'),
        plan: s.plan.needs,
        planShare: s.ratio.needs / 100,
        actual: s.needs,
        share: of(s.needs),
      },
      {
        name: tr('common.wants'),
        plan: s.plan.wants,
        planShare: s.ratio.wants / 100,
        actual: s.wants,
        share: of(s.wants),
      },
      { name: tr('common.saved'), plan: s.plan.saved, planShare: saved, actual: s.saved, share: of(s.saved) },
    ];
  });

  protected readonly lead = computed(() => {
    const r = this.r();
    if (!r) return '';
    if (this.rolling()) return tr('reports.lastTwelveSoFar', { end: dayMonth(r.end) });
    return r.inProgress
      ? tr('reports.yearSoFar', { year: r.year, end: dayMonth(r.end) })
      : tr('reports.wholeYear', { year: r.year });
  });
  protected readonly skipped = computed(() => (this.r() ? skippedText(this.r()!.skipped) : ''));
  /** Statements begin after the first day of the year. */
  protected readonly lateStart = computed(() => {
    const r = this.r();
    if (!r?.dataStart) return null;
    const first = this.rolling() ? this.flow().months[0]!.month : `${r.year}-01`;
    return r.dataStart > `${first}-01` ? r.dataStart : null;
  });

  protected readonly netPoints = computed(() => {
    const points = (this.r()?.net.points ?? []).filter((p) => p.total !== null);
    return { dates: points.map((p) => p.date), values: points.map((p) => p.total!) };
  });
  /** A home, a car or another thing counts in net wealth somewhere in the year. */
  protected readonly hasThings = computed(() => (this.r()?.net.points ?? []).some((p) => p.things > 0));
  protected readonly hasDeposits = computed(() => (this.r()?.net.points ?? []).some((p) => p.deposits > 0));
  /** The chart of net wealth without things, as it was counted before they were. */
  protected readonly withoutThings = computed(() => this.hasThings() && this.view().things === 'out');
  /** Only with loans or things: without them net wealth is the total above. */
  protected readonly netLine = computed(() => {
    const r = this.r();
    const points = (r?.net.points ?? []).filter((p) => p.net !== null);
    if ((!r?.loans.loans.length && !this.hasThings()) || !points.length) return null;
    const out = this.withoutThings();
    const things = this.hasThings() && !out;
    const shown = (p: NetPoint) => (out ? Math.round((p.net! - p.things) * 100) / 100 : p.net!);
    return {
      dates: points.map((p) => p.date),
      values: points.map(shown),
      last: points.at(-1)!.net!,
      first: points[0]!,
      change: Math.round((points.at(-1)!.net! - points[0]!.net!) * 100) / 100,
      parts: (i: number) => [
        { label: tr('reports.savingsAndInvestments'), value: this.zl(points[i]!.total!) },
        ...(things ? [{ label: tr('reports.things'), value: this.zl(points[i]!.things) }] : []),
        { label: tr('common.loans'), value: this.zl(-points[i]!.debt) },
      ],
    };
  });
  /** Where today's value of a home comes from, when it is an estimate. */
  protected readonly estimate = computed(() => {
    const q = this.r()?.net.estimate;
    return q ? tr('reports.thingsEstimate', { quarter: q.slice(6), year: q.slice(0, 4) }) : null;
  });
  protected leaveOutThings(out: boolean) {
    this.view.update((v) => ({ ...v, things: out ? 'out' : '' }));
  }
  protected readonly growth = computed(() => (this.r() ? growthBars(this.r()!.net, this.r()!.end) : []));
  /** Income minus spending over the same days as the growth, when both start with the year. */
  protected readonly flowGap = computed(() => {
    const r = this.r();
    if (!r || r.net.saved === null || r.net.start !== `${r.year - 1}-12-31` || this.lateStart()) return null;
    const flow = r.flow.total.saved;
    return { flow, gap: Math.round((r.net.saved - flow) * 100) / 100 };
  });
  protected readonly loanLeft = computed(
    () => (this.r()?.loans.loans ?? []).reduce((s, l) => s + Math.round(l.balance * 100), 0) / 100,
  );

  protected readonly flowBars = computed(() => flowBars(this.r() ? this.flow().months : []));
  protected readonly flowLegend = computed<LegendItem[]>(() => [
    { kind: 'outline', label: tr('common.income') },
    { kind: 'bar', label: tr('common.spending') },
    ...(this.r()?.inProgress ? [{ kind: 'hatched' as const, label: tr('reports.monthInProgress') }] : []),
  ]);
  protected readonly shareBars = computed(() => shareBars(this.r() ? this.flow().months : []));
  protected readonly categoryRows = computed(() => categoryRows(this.r()?.categories.rows ?? []));
  protected readonly loanBars = computed(() => {
    const r = this.r();
    return r ? loanBars(r.loans.years, r.year, r.inProgress) : [];
  });

  protected pickYear(year: number) {
    this.view.update((v) =>
      year === ROLLING ? { ...v, year: '', range: '12m' } : { ...v, year: String(year), range: '' },
    );
  }
  protected pickTab(tab: Tab) {
    this.view.update((v) => ({ ...v, view: tab }));
  }
  /** On paper nothing can be opened, so the tables under the charts are open there. */
  protected print() {
    for (const d of document.querySelectorAll<HTMLDetailsElement>('app-reports-page .plain details'))
      d.open = true;
    window.print();
  }
}
