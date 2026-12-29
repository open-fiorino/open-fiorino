import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Failure } from '../../core/failure';
import type { ReminderKind } from '../../core/reminders';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { urlState } from '../../core/url-state';
import { Header } from '../../shell/header';
import { Button, Card, Check, day, Notice, Pill, Skeleton } from '../../ui';
import { EnvelopeSettings } from '../envelopes/envelope-settings';
import { ReminderOptions } from '../settings/reminder-options';
import { CategoryKinds } from './category-kinds';
import { MethodQuiz } from './method-quiz';
import { MethodWindow } from './method-window';
import {
  ADD_ONS,
  type AddOn,
  addOnsOf,
  BILLS,
  BUDGETS,
  type Budget,
  METHODS,
  type MethodId,
  type Methods,
} from './model';
import { SavingSettingsStore } from './settings-store';

const IDS = METHODS.map((m) => m.id) as string[];

/** Everything Saving lets set, on one screen: the budget, add-ons, envelopes or categories, and reminders. */
@Component({
  selector: 'app-saving-settings-page',
  imports: [
    Button,
    Card,
    CategoryKinds,
    Check,
    EnvelopeSettings,
    Failure,
    Header,
    MethodQuiz,
    MethodWindow,
    Notice,
    Pill,
    ReminderOptions,
    Skeleton,
    TranslocoPipe,
  ],
  providers: [SavingSettingsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.page.html',
  styleUrl: '../settings/pillar-settings.css',
})
export class SavingSettingsPage {
  protected readonly store = inject(SavingSettingsStore);
  protected readonly canWrite = this.store.canWrite;
  protected readonly budgets = BUDGETS;
  protected readonly addOnsOf = addOnsOf;
  private readonly features = inject(Features);
  /** Envelopes only with a budget, payments only while they show. */
  protected readonly reminders = computed<ReminderKind[]>(() => [
    ...(this.features.budgeting() ? (['envelope'] as const) : []),
    ...(this.features.bills() ? (['payment'] as const) : []),
    'statement',
    'deposit',
    'bank',
  ]);
  /** `?method=jars` opens the window of a method, also from addresses of the screen of methods from before. */
  private readonly state = urlState({ method: '' });
  protected readonly shown = computed<MethodId | null>(() => {
    const m = this.state().method;
    return IDS.includes(m) ? (m as MethodId) : null;
  });
  protected readonly quiz = signal(false);
  /** Bumped when a window closes or a switch fails, so radios and boxes show the stored state again. */
  protected readonly epoch = signal(0);

  constructor() {
    let was: MethodId | null = null;
    effect(() => {
      const now = this.shown();
      if (was && !now) this.epoch.update((n) => n + 1);
      was = now;
    });
  }

  protected show(id: MethodId | null) {
    this.state.set({ method: id ?? '' });
  }

  protected fromQuiz(id: MethodId) {
    this.quiz.set(false);
    this.show(id);
  }

  protected pickBudget(id: Budget, m: Methods) {
    if (id !== m.budget) this.show(id);
  }

  /** Switching on shows the add-on first; switching off is at once, with undo. */
  protected async turn(id: AddOn, on: boolean) {
    if (on) return this.show(id);
    const name = nameOf(id);
    if (!(await this.store.change({ [id]: false }, tr('savings.methodOff', { name }))))
      this.epoch.update((n) => n + 1);
  }

  protected hint(id: AddOn, m: Methods): string {
    const short = [...ADD_ONS, BILLS].find((a) => a.id === id)!.short;
    if (id === 'payFirst' && m.payFirst)
      return tr('savings.payFirstSet', { percent: m.payFirstPercent, day: m.payFirstDay });
    if (id === 'week52' && m.week52 && m.week52Start)
      return tr(m.week52Down ? 'savings.weeksSetDown' : 'savings.weeksSetUp', { start: day(m.week52Start) });
    return short;
  }
}

const nameOf = (id: AddOn) => [...ADD_ONS, BILLS].find((a) => a.id === id)!.name;
