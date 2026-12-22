import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { Api, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { urlState } from '../../core/url-state';
import { Submit } from '../../core/submit';
import {
  Sort,
  Actions,
  type Bar,
  BarChart,
  Button,
  Card,
  Details,
  Dialog,
  Field,
  Form,
  isMonth,
  longMonth,
  Meter,
  type MeterPart,
  MoneyPipe,
  MonthPicker,
  Notice,
  type Option,
  percent,
  PercentPipe,
  Segmented,
  shortMonth,
  Skeleton,
  SortHead,
  Table,
  UiInput,
  UiNumber,
  Legend,
  Pill,
  type LegendItem,
} from '../../ui';
import { today } from '../../core/today';
import { type CategoryKind, type Kind, PRESETS, ratioName, type SplitMonth } from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

const KINDS: Option<Kind>[] = [
  { value: 'need', label: tr('savings.need') },
  { value: 'want', label: tr('savings.want') },
];

/** 50/30/20 on the household's own data: plan against the month, own split, categories and six months. */
@Component({
  selector: 'app-split-page',
  imports: [
    Pill,
    Legend,
    Failure,
    Header,
    HeaderAction,
    SortHead,
    TranslocoPipe,
    Actions,
    BarChart,
    Button,
    Card,
    Details,
    Dialog,
    Field,
    Form,
    FormsModule,
    Meter,
    MoneyPipe,
    MonthPicker,
    Notice,
    PercentPipe,
    RouterLink,
    Segmented,
    Skeleton,
    Table,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './split.page.html',
  styleUrl: './savings.page.css',
})
export class SplitPage {
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  protected readonly canWrite = inject(Auth).canWrite;
  private readonly day = today();
  /** `?month=2026-12`; the back button returns to the month shown before. */
  private readonly state = urlState({ month: this.day.slice(0, 7) }, { push: ['month'] });
  protected readonly month = computed(() => {
    const m = this.state().month;
    return isMonth(m) ? m : this.day.slice(0, 7);
  });
  protected readonly view = get<SplitMonth>(() => ({
    url: 'savings/split',
    query: { month: this.month(), day: this.day },
  }));
  protected readonly data = latest(this.view);

  protected readonly kinds = KINDS;
  protected readonly monthLabel = computed(() => longMonth(this.month()));
  protected readonly inProgress = computed(() => this.month() === this.day.slice(0, 7));
  protected readonly pct = (x: number) => percent(x, { digits: 0 });

  protected readonly form = new Submit();
  /** Buttons outside the form: kinds, presets, switching on. */
  protected readonly act = new Submit();
  protected readonly message = linkedSignal({ source: this.month, computation: () => '' });
  protected readonly confirming = signal(false);

  protected readonly presets: Option<string>[] = [
    ...PRESETS.map((p) => ({ value: p.label, label: p.label })),
    { value: 'own', label: tr('savings.ratioOwn') },
  ];
  protected readonly preset = linkedSignal(() => {
    const r = this.data()?.ratio;
    if (!r) return '50/30/20';
    return PRESETS.find((p) => p.needs === r.needs && p.wants === r.wants)?.label ?? 'own';
  });
  protected readonly presetNote = computed(
    () => PRESETS.find((p) => p.label === this.preset())?.note ?? tr('savings.ownPercents'),
  );
  protected readonly needs = linkedSignal<number | null>(() => this.data()?.ratio.needs ?? 50);
  protected readonly wants = linkedSignal<number | null>(() => this.data()?.ratio.wants ?? 30);
  protected readonly saveShare = computed(() => 100 - Number(this.needs() ?? 0) - Number(this.wants() ?? 0));

  protected readonly planName = computed(() => {
    const r = this.data()?.ratio;
    return r ? ratioName(r) : '';
  });
  /** Saved share of this month's income; null without income. */
  protected readonly share = computed(() => {
    const d = this.data();
    return d && d.income > 0 ? d.saved / d.income : null;
  });
  protected readonly target = computed(() => {
    const r = this.data()?.ratio;
    return r ? (100 - r.needs - r.wants) / 100 : 0;
  });

  protected readonly rows = computed(() => {
    const d = this.data();
    if (!d) return [];
    const of = (x: number) => (d.income > 0 ? x / d.income : 0);
    return [
      {
        name: tr('common.needs'),
        plan: d.plan.needs,
        actual: d.needs,
        share: of(d.needs),
        planShare: d.ratio.needs / 100,
      },
      {
        name: tr('common.wants'),
        plan: d.plan.wants,
        actual: d.wants,
        share: of(d.wants),
        planShare: d.ratio.wants / 100,
      },
      {
        name: tr('common.saved'),
        plan: d.plan.saved,
        actual: d.saved,
        share: of(d.saved),
        planShare: this.target(),
      },
    ];
  });
  /** Needs dark, wants light; what is left of the bar is saved. */
  protected readonly legend: LegendItem[] = [
    { kind: 'bar', label: tr('common.needs') },
    { kind: 'soft', label: tr('common.wants') },
    { kind: 'outline', label: tr('common.saved') },
  ];
  protected readonly planParts = computed<MeterPart[]>(() =>
    this.rows()
      .slice(0, 2)
      .map((r, i) => ({ share: r.planShare, tone: TONES[i] })),
  );
  protected readonly actualParts = computed<MeterPart[]>(() => {
    const r = this.rows();
    const spent = Math.min(1, r[0].share + r[1].share);
    const needs = Math.min(1, r[0].share);
    return [
      { share: needs, tone: TONES[0] },
      { share: spent - needs, tone: TONES[1] },
    ];
  });

  protected readonly bars = computed<Bar[]>(() =>
    (this.data()?.months ?? []).map((m) => ({
      label: shortMonth(m.month),
      name: longMonth(m.month),
      value: m.share === null ? null : Math.max(0, m.share),
      pending: m.inProgress,
    })),
  );
  protected readonly trend = computed(() => {
    const d = this.data();
    if (!d) return '';
    const t = this.target();
    const full = d.months.filter((m) => !m.inProgress && m.share !== null);
    if (!full.length) return tr('savings.tooLittleData');
    if (t <= 0) return tr('savings.splitWithoutSaving');
    const below = full.filter((m) => m.share! < t).length;
    return below
      ? tr('savings.belowTargetMonths', { target: this.pct(t), below, months: full.length })
      : tr('savings.aboveTargetAll', { target: this.pct(t) });
  });
  protected readonly average = computed(() => {
    const full = (this.data()?.months ?? []).filter((m) => !m.inProgress && m.income > 0);
    const income = full.reduce((s, m) => s + m.income, 0);
    return income > 0 ? full.reduce((s, m) => s + m.saved, 0) / income : null;
  });

  /** Months with transactions; a plan may go ahead of them. */
  protected readonly months = get<string[]>(() => ({ url: 'bank/months' }));

  protected setMonth(m: string) {
    this.state.set({ month: m });
  }

  protected async setKind(c: CategoryKind, kind: Kind) {
    if (c.id === null || c.kind === kind) return;
    if (!(await this.act.run(() => this.api.put(`savings/categories/${c.id}`, { kind })))) return;
    this.message.set(tr(kind === 'need' ? 'savings.markedNeed' : 'savings.markedWant', { name: c.name }));
    this.view.reload();
  }

  protected async pickPreset(label: string) {
    this.preset.set(label);
    const p = PRESETS.find((x) => x.label === label);
    if (!p) return;
    await this.saveRatio(p.needs, p.wants, this.act);
  }

  protected saveOwn() {
    void this.saveRatio(Number(this.needs()), Number(this.wants()), this.form);
  }

  private async saveRatio(needs: number, wants: number, state: Submit) {
    if (!(await state.run(() => this.api.put('savings', { needs, wants })))) return;
    this.message.set(tr('savings.splitSaved', { wants: ratioName({ needs, wants }) }));
    this.view.reload();
  }

  protected async enable() {
    if (!(await this.act.run(() => this.api.put('savings', { budget: '503020' })))) return;
    this.confirming.set(false);
    this.message.set(tr('savings.splitIsMethod'));
    this.view.reload();
    void this.features.load();
  }
}

const TONES: MeterPart['tone'][] = ['dark', 'light'];
