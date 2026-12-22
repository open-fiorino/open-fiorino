import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import {
  Button,
  Card,
  DayPipe,
  Dialog,
  Empty,
  Icon,
  Notice,
  Picture,
  plural,
  Sign,
  Skeleton,
} from '../../ui';
import { BadgeSign } from './badge-sign';
import {
  type CrestOn,
  type CrestView,
  crestName,
  drawnMonths,
  type Moment,
  ruleLine,
  RULES,
  sentence,
  signs,
  type Streak,
} from './model';
import { MOMENT_TEXTS, momentName, STREAK_TEXTS } from './texts';

/** "Mój herb": the crest of five rules, the moments that happened, and the streaks. */
@Component({
  selector: 'app-crest-page',
  imports: [
    BadgeSign,
    Button,
    Card,
    DayPipe,
    Dialog,
    Empty,
    Failure,
    Header,
    HeaderAction,
    Icon,
    Notice,
    Picture,
    Sign,
    Skeleton,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './crest.page.html',
  styleUrl: './crest.page.css',
})
export class CrestPage {
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  protected readonly data = get<CrestView>(() => ({ url: 'badges' }));
  protected readonly view = computed<CrestOn | null>(() => {
    const v = this.data.hasValue() ? this.data.value() : undefined;
    return v && !v.off ? v : null;
  });
  protected readonly hidden = computed(() => this.data.hasValue() && !!this.data.value()?.off);
  protected readonly met = computed(() => (this.view()?.rules ?? []).filter((r) => r.met).length);

  protected readonly ruleTexts = RULES;
  protected readonly crestName = crestName;
  protected readonly sentence = sentence;
  protected readonly ruleLine = ruleLine;
  protected readonly signs = signs;
  protected readonly momentName = momentName;
  protected readonly how = (m: Moment) => MOMENT_TEXTS[m.id].how;
  protected readonly streakTexts = STREAK_TEXTS;
  protected readonly rulesText = (n: number) => tr('badges.rulesOf', { count: n });

  /** Rules and moments opened, by key. */
  protected readonly opened = signal<Record<string, boolean>>({});
  /** How many times a moment or a streak was drawn again, by key. */
  protected readonly again = signal<Record<string, number>>({});
  protected readonly momentKey = (m: Moment) => `${m.id}-${m.level}`;
  protected toggle(key: string) {
    const open = !this.opened()[key];
    this.opened.update((all) => ({ ...all, [key]: open }));
    if (open) this.redraw(key);
  }
  protected redraw(key: string) {
    this.again.update((all) => ({ ...all, [key]: (all[key] ?? 0) + 1 }));
  }

  /** Streaks shown with all their years, not only the last ones. */
  protected readonly whole = signal<Record<string, boolean>>({});
  protected readonly months = (s: Streak) => drawnMonths(s, this.whole()[s.id]);
  protected monthsText(s: Streak): string {
    return s.done
      ? `${plural(s.done, 'badges.monthCount')} ${this.streakTexts[s.id].of}`
      : tr('badges.streakNone');
  }
  protected toggleWhole(s: Streak) {
    this.whole.update((all) => ({ ...all, [s.id]: !all[s.id] }));
  }

  protected readonly setting = signal(false);
  protected readonly form = new Submit();
  protected async hide(off: boolean) {
    const ok = await this.form.run(() => this.api.patch('badges/prefs', { off }));
    this.data.reload();
    if (!ok) return;
    this.setting.set(false);
    void this.features.load();
  }
}
