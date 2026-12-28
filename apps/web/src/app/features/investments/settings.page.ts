import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import type { ReminderKind } from '../../core/reminders';
import { today } from '../../core/today';
import { Header } from '../../shell/header';
import { Button, Card, Icon, longMonth, money, Notice, plural, quantity, Skeleton } from '../../ui';
import { RemovedNotice, RemoveDialog, type Thing } from '../removal/removal';
import { AddonCheck } from '../settings/addon-check';
import { ReminderOptions } from '../settings/reminder-options';
import { SettingRow } from '../settings/setting-row';
import type { Relief } from '../tax/relief-model';
import { TaxRateDialog, taxRateText } from '../tax/tax-rate-dialog';
import { AccountDialog } from './account-dialog';
import { GoalDialog, type GoalView } from './goal-card';
import { BenchmarkDialog, NoteDialog, PlanDialog } from './mix-dialogs';
import { type Account, type AssetClass, CLASS_NAMES, type Mix, wrapperLabel } from './model';
import { InvestmentsStore } from './store';

type Window = 'goal' | 'plan' | 'fund' | 'note' | 'tax' | 'account';

/** Everything Investing lets set, on one screen: the portfolio, the accounts, taxes and reminders. */
@Component({
  selector: 'app-investing-settings-page',
  imports: [
    AccountDialog,
    AddonCheck,
    BenchmarkDialog,
    Button,
    Card,
    Failure,
    GoalDialog,
    Header,
    Icon,
    NoteDialog,
    Notice,
    PlanDialog,
    ReminderOptions,
    RemovedNotice,
    RemoveDialog,
    SettingRow,
    Skeleton,
    TaxRateDialog,
    TranslocoPipe,
  ],
  providers: [InvestmentsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.page.html',
  styleUrl: '../settings/pillar-settings.css',
})
export class InvestingSettingsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly features = inject(Features);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  protected readonly year = Number(today().slice(0, 4));

  protected readonly goalView = get<GoalView>(() => {
    this.store.version();
    return { url: 'investments/goal' };
  });
  protected readonly goal = latest(this.goalView);
  protected readonly mixView = get<Mix>(() => {
    this.store.version();
    return { url: 'investments/mix' };
  });
  protected readonly mix = latest(this.mixView);
  protected readonly reliefView = get<Relief>(() => {
    this.store.version();
    return this.features.on('tax') ? { url: `tax/relief/${this.year}` } : undefined;
  });
  protected readonly relief = latest(this.reliefView);
  protected readonly me = computed(() => this.relief()?.people.find((p) => p.me) ?? null);

  protected readonly window = signal<Window | null>(null);
  protected readonly account = signal<Account | null>(null);
  protected readonly message = signal('');
  protected readonly picked = signal<Thing | null>(null);
  protected readonly removing = signal(false);

  protected readonly goalText = computed(() => {
    const g = this.goal()?.goal;
    return g
      ? tr('investments.goalShort', { amount: money(g.amount, { digits: 0 }), month: longMonth(g.month) })
      : '';
  });
  protected readonly planText = computed(() => {
    const plan = this.mix()?.plan;
    if (!plan) return '';
    return (Object.keys(CLASS_NAMES) as AssetClass[])
      .filter((k) => plan[k] > 0)
      .map((k) => `${CLASS_NAMES[k].toLowerCase()} ${quantity(plan[k])}%`)
      .join(', ');
  });
  protected readonly fundText = computed(() => this.mix()?.benchmark?.symbol ?? '');
  protected readonly notedText = computed(() => {
    const n = (this.mix()?.instruments ?? []).filter(
      (i) => i.noted.assetClass !== null || i.noted.region !== null,
    ).length;
    return n ? plural(n, 'investments.notedCount') : '';
  });
  protected readonly taxText = computed(() => {
    const s = this.me()?.settings;
    return s?.saved ? taxRateText(s) : '';
  });
  /** The window of the class needs a share or a fund to pick. */
  protected readonly reminderKinds = computed<ReminderKind[]>(() =>
    this.features.on('tax') ? ['ike', 'pit', 'price'] : ['price'],
  );
  protected readonly canNote = computed(() => this.canWrite() && !!this.mix()?.instruments.length);

  protected show(w: Window | null) {
    this.window.set(w);
  }
  protected isOpen(w: Window) {
    return this.window() === w;
  }
  protected setOpen(w: Window, open: boolean) {
    if (open) this.window.set(w);
    else if (this.window() === w) this.window.set(null);
  }

  protected editAccount(a: Account | null) {
    this.account.set(a);
    this.show('account');
  }

  protected accountSaved(added: boolean) {
    this.message.set(added ? tr('investments.accountAdded') : tr('common.changesSaved'));
    this.changed();
  }

  protected removeAccount(a: Account) {
    this.picked.set({ kind: 'broker', id: a.id, name: a.name });
    this.removing.set(true);
  }

  protected changed() {
    this.store.reload();
  }

  protected kindOf(a: Account) {
    return wrapperLabel(a.wrapper);
  }
}
