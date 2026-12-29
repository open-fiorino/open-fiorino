import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  model,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Check,
  Dialog,
  Facts,
  Field,
  Form,
  Icon,
  longMonth,
  MoneyPipe,
  Notice,
  type Option,
  Pill,
  Segmented,
  Stat,
  Stats,
  UiInput,
  UiNumber,
} from '../../ui';
import {
  type AddOn,
  BILLS,
  enabled,
  isBudget,
  keptAddOns,
  METHODS,
  type MethodId,
  noBudgetBody,
  ratioName,
  weeks,
} from './model';
import { SavingSettingsStore } from './settings-store';

/** One method in a window: what it gives, whom it suits, a preview on the home's month, and switching it. */
@Component({
  selector: 'app-method-window',
  imports: [
    Actions,
    Button,
    Check,
    Dialog,
    Facts,
    Field,
    Form,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    Pill,
    RouterLink,
    Segmented,
    Stat,
    Stats,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './method-window.html',
  styleUrl: './savings.page.css',
})
export class MethodWindow {
  protected readonly store = inject(SavingSettingsStore);
  protected readonly canWrite = this.store.canWrite;
  /** The method shown; none: closed. */
  readonly method = model<MethodId | null>(null);
  protected readonly open = computed(() => this.method() !== null);
  protected readonly info = computed(() => METHODS.find((m) => m.id === (this.method() ?? 'envelopes'))!);
  protected readonly isBudget = isBudget;
  protected readonly ratioName = ratioName;
  protected readonly monthLabel = longMonth(this.store.day.slice(0, 7));
  protected readonly on = computed(() => {
    const id = this.method();
    return !!id && this.store.isOn(id);
  });
  protected readonly current = computed(() => {
    const m = this.store.methods();
    return m ? enabled(m)[0]! : '';
  });

  protected readonly form = new Submit();
  protected readonly percents: Option<number>[] = [10, 15, 20, 25].map((p) => ({ value: p, label: `${p}%` }));
  protected readonly directions: Option<string>[] = [
    { value: 'up', label: tr('savings.ascending') },
    { value: 'down', label: tr('savings.descending') },
  ];
  private readonly methods = this.store.methods;
  protected readonly percent = linkedSignal(() => this.methods()?.payFirstPercent ?? 20);
  protected readonly payday = linkedSignal<number | null>(() => this.methods()?.payFirstDay ?? 10);
  protected readonly start = linkedSignal(() => this.methods()?.week52Start ?? nextMonday(this.store.day));
  protected readonly direction = linkedSignal(() => (this.methods()?.week52Down ? 'down' : 'up'));
  protected readonly quarters = computed(() => weeks(this.direction() === 'down'));
  /** Without a budget: the add-ons on now, then payments; ticked ones stay or come on. */
  protected readonly extras = computed(() => {
    const m = this.methods();
    return m ? [...keptAddOns(m), BILLS] : [];
  });
  protected readonly keep = signal<Partial<Record<AddOn, boolean>>>({});
  protected readonly payFirstAmount = computed(() => {
    const income = this.store.data.value()?.payFirst.income ?? 0;
    return Math.floor(Math.round(income * 100) * (this.percent() / 100)) / 100;
  });

  constructor() {
    // Each opening starts from what is saved, not from what was typed and left.
    effect(() => {
      if (!this.method()) return;
      const m = this.methods();
      this.percent.set(m?.payFirstPercent ?? 20);
      this.payday.set(m?.payFirstDay ?? 10);
      this.start.set(m?.week52Start ?? nextMonday(this.store.day));
      this.direction.set(m?.week52Down ? 'down' : 'up');
      this.keep.set(Object.fromEntries((m ? keptAddOns(m) : []).map((a) => [a.id, true])));
      this.form.reset();
      this.store.act.reset();
    });
  }

  protected close() {
    this.method.set(null);
  }

  protected tick(id: AddOn, on: boolean) {
    this.keep.update((k) => ({ ...k, [id]: on }));
  }

  protected async turnOn() {
    const id = this.method()!;
    const name = this.info().name;
    const m = this.methods();
    const ok =
      id === 'none'
        ? !!m && (await this.store.change(noBudgetBody(m, this.keep()), tr('savings.noneOn')))
        : isBudget(id)
          ? await this.store.change({ budget: id }, tr('savings.methodOn', { name }))
          : await this.store.change(this.addOnBody(id), tr('savings.addonOn', { name }));
    if (ok) this.close();
  }

  protected async turnOff() {
    const id = this.method() as AddOn;
    if (await this.store.change({ [id]: false }, tr('savings.methodOff', { name: this.info().name })))
      this.close();
  }

  /** The form of pay yourself first and of the 52 weeks: switches on, or saves when on. */
  protected async save() {
    const id = this.method() as AddOn;
    const text = this.on()
      ? tr('savings.settingsSaved')
      : tr('savings.addonNamedOn', { name: this.info().name });
    if (await this.store.change(this.addOnBody(id), text, this.form)) this.close();
  }

  private addOnBody(id: AddOn): Record<string, unknown> {
    if (id === 'payFirst')
      return { payFirst: true, payFirstPercent: this.percent(), payFirstDay: Number(this.payday()) };
    if (id === 'week52') {
      const m = this.methods();
      const same = m?.week52Start === this.start() && m.week52Down === (this.direction() === 'down');
      return same
        ? { week52: true }
        : { week52: true, week52Start: this.start(), week52Down: this.direction() === 'down' };
    }
    return { [id]: true };
  }
}

/** The first Monday after `day` (or `day` itself on a Monday). */
function nextMonday(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}
