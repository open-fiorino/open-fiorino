import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Features } from '../../core/features';
import { urlState } from '../../core/url-state';
import {
  Actions,
  Button,
  Card,
  Details,
  Dialog,
  Field,
  Form,
  Icon,
  longMonth,
  MoneyPipe,
  Notice,
  type Option,
  Pill,
  Segmented,
  Skeleton,
  Stat,
  UiInput,
  UiNumber,
  Stats,
  Facts,
} from '../../ui';
import { today } from '../../core/today';
import {
  ADD_ONS,
  type AddOn,
  BUDGETS,
  enabled,
  isBudget,
  METHODS,
  type MethodId,
  type Methods,
  type Overview,
  QUESTIONS,
  ratioName,
  recommend,
  weeks,
} from './model';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

const IDS = METHODS.map((m) => m.id) as string[];

/** Saving methods: one budget, any add-ons, a preview on the household's own data and three questions.
 * A part of the saving settings. */
@Component({
  selector: 'app-saving-methods',
  imports: [
    Failure,
    TranslocoPipe,
    Facts,
    Stats,
    Actions,
    Button,
    Card,
    Details,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    Pill,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './saving-methods.html',
  styleUrl: './savings.page.css',
})
export class SavingMethods {
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly day = today();
  protected readonly data = get<Overview>(() => ({ url: 'savings', query: { day: this.day } }));
  protected readonly state = urlState({ method: 'envelopes' });
  protected readonly sel = computed<MethodId>(() =>
    IDS.includes(this.state().method) ? (this.state().method as MethodId) : 'envelopes',
  );
  protected readonly info = computed(() => METHODS.find((m) => m.id === this.sel())!);
  protected readonly budgets = BUDGETS;
  protected readonly addOns = ADD_ONS;
  protected readonly isBudget = isBudget;
  protected readonly ratioName = ratioName;
  protected readonly monthLabel = longMonth(this.day.slice(0, 7));

  protected readonly form = new Submit();
  /** Buttons outside a form: switching methods on and off, undo. */
  protected readonly act = new Submit();
  protected readonly message = signal('');
  /** Settings before the last change, for "Undo". */
  protected readonly previous = signal<Methods | null>(null);
  protected readonly confirming = signal(false);

  protected readonly methods = computed(() =>
    this.data.hasValue() ? this.data.value()?.methods : undefined,
  );
  protected readonly enabledNames = computed(() => {
    const m = this.methods();
    return m ? enabled(m) : [];
  });
  protected isOn(id: MethodId): boolean {
    const m = this.methods();
    if (!m) return false;
    return isBudget(id) ? m.budget === id : m[id as AddOn];
  }
  protected readonly selOn = computed(() => this.isOn(this.sel()));

  protected pick(id: MethodId) {
    this.state.update((s) => ({ ...s, method: id }));
  }

  protected readonly percents: Option<number>[] = [10, 15, 20, 25].map((p) => ({ value: p, label: `${p}%` }));
  protected readonly directions: Option<string>[] = [
    { value: 'up', label: tr('savings.ascending') },
    { value: 'down', label: tr('savings.descending') },
  ];
  protected readonly percent = linkedSignal(() => this.methods()?.payFirstPercent ?? 20);
  protected readonly payday = linkedSignal<number | null>(() => this.methods()?.payFirstDay ?? 10);
  protected readonly start = linkedSignal(() => this.methods()?.week52Start ?? nextMonday(this.day));
  protected readonly direction = linkedSignal(() => (this.methods()?.week52Down ? 'down' : 'up'));
  protected readonly quarters = computed(() => weeks(this.direction() === 'down'));
  protected readonly payFirstAmount = computed(() => {
    const income = this.data.value()?.payFirst.income ?? 0;
    return Math.floor(Math.round(income * 100) * (this.percent() / 100)) / 100;
  });

  protected readonly step = signal(0);
  protected readonly answers = signal<number[]>([]);
  protected readonly questions = QUESTIONS;
  protected readonly question = computed(() => QUESTIONS[Math.min(this.step(), QUESTIONS.length - 1)]);
  protected readonly recommended = computed(() =>
    this.step() >= QUESTIONS.length ? METHODS.find((m) => m.id === recommend(this.answers()))! : null,
  );

  protected answer(i: number) {
    this.answers.update((a) => [...a.slice(0, this.step()), i]);
    this.step.update((s) => s + 1);
  }
  protected back() {
    this.step.update((s) => Math.max(0, s - 1));
  }
  protected restart() {
    this.step.set(0);
    this.answers.set([]);
  }

  /** Switches the selected method on; a budget asks first because it replaces the other one. */
  protected enable() {
    const id = this.sel();
    if (isBudget(id)) {
      this.confirming.set(true);
      return;
    }
    void this.change(this.addOnBody(id as AddOn, true), tr('savings.addonOn', { name: this.info().name }));
  }

  protected async switchBudget() {
    const id = this.sel();
    const ok = await this.change({ budget: id }, tr('savings.methodOn', { name: this.info().name }));
    if (ok) this.confirming.set(false);
  }

  protected disable() {
    const id = this.sel() as AddOn;
    void this.change({ [id]: false }, tr('savings.methodOff', { name: this.info().name }));
  }

  /** Saves the settings of an add-on that is on already. */
  protected save() {
    const id = this.sel() as AddOn;
    const name = this.info().name;
    void this.change(
      this.addOnBody(id, true),
      this.selOn() ? tr('savings.settingsSaved') : tr('savings.addonNamedOn', { name }),
      this.form,
    );
  }

  protected async undo() {
    const p = this.previous();
    if (!p) return;
    const { payFirstDone: _a, week52Done: _b, week52Start, week52Down, ...rest } = p;
    const now = this.methods();
    const body = {
      ...rest,
      ...(week52Start && week52Start !== now?.week52Start ? { week52Start } : {}),
      ...(week52Down !== now?.week52Down ? { week52Down } : {}),
    };
    if (await this.act.run(() => this.api.put('savings', body))) {
      this.previous.set(null);
      this.message.set(tr('savings.previousRestored'));
      this.data.reload();
      void this.features.load();
    }
  }

  private addOnBody(id: AddOn, on: boolean): Record<string, unknown> {
    if (id === 'payFirst')
      return { payFirst: on, payFirstPercent: this.percent(), payFirstDay: Number(this.payday()) };
    if (id === 'week52') {
      const m = this.methods();
      const same = m?.week52Start === this.start() && m.week52Down === (this.direction() === 'down');
      return same
        ? { week52: on }
        : { week52: on, week52Start: this.start(), week52Down: this.direction() === 'down' };
    }
    return { [id]: on };
  }

  private async change(body: Record<string, unknown>, message: string, state = this.act): Promise<boolean> {
    const before = this.methods() ?? null;
    if (!(await state.run(() => this.api.put('savings', body)))) return false;
    this.previous.set(before);
    this.message.set(message);
    this.data.reload();
    void this.features.load();
    return true;
  }
}

/** The first Monday after `day` (or `day` itself on a Monday). */
function nextMonday(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}
