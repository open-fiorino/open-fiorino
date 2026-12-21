import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import {
  Button,
  Card,
  Check,
  DayPipe,
  Dialog,
  Empty,
  Meter,
  Notice,
  type Option,
  Picture,
  plural,
  Segmented,
  Sign,
  Skeleton,
} from '../../ui';
import { BadgeDialog } from './badge-dialog';
import { BadgeSign } from './badge-sign';
import {
  type Badge,
  type BadgesOn,
  type BadgesView,
  drawnMonths,
  filtered,
  levelOf,
  levelText,
  pointsText,
  progress,
  shelves,
  signs,
  type Streak,
} from './model';
import { BADGE_TEXTS, CREST_NAMES, SECTION_NAMES, STREAK_TEXTS } from './texts';

/** The crest, streaks and badges of a person and their home. */
@Component({
  selector: 'app-badges-page',
  imports: [
    BadgeDialog,
    BadgeSign,
    Button,
    Card,
    Check,
    DayPipe,
    Dialog,
    Empty,
    Failure,
    Header,
    HeaderAction,
    Meter,
    Notice,
    Picture,
    Segmented,
    Sign,
    Skeleton,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './badges.page.html',
  styleUrl: './badges.page.css',
})
export class BadgesPage {
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  protected readonly auth = inject(Auth);
  protected readonly data = get<BadgesView>(() => ({ url: 'badges' }));
  protected readonly state = urlState({ whose: '', seen: '' });
  protected readonly view = computed<BadgesOn | null>(() => {
    const v = this.data.hasValue() ? this.data.value() : undefined;
    return v && !v.off ? v : null;
  });
  protected readonly hidden = computed(() => this.data.hasValue() && !!this.data.value()?.off);

  protected readonly whose: Option<string>[] = [
    { value: '', label: tr('badges.all') },
    { value: 'mine', label: tr('badges.whoseMine') },
    { value: 'home', label: tr('badges.whoseHome') },
  ];
  protected readonly seen: Option<string>[] = [
    { value: '', label: tr('badges.all') },
    { value: 'open', label: tr('badges.open') },
    { value: 'private', label: tr('badges.private') },
  ];
  protected readonly shelves = computed(() =>
    shelves(filtered(this.view()?.badges ?? [], this.state().whose, this.state().seen)),
  );
  protected readonly running = computed(() => (this.view()?.streaks ?? []).filter((s) => s.on));
  protected readonly optional = computed(() => (this.view()?.streaks ?? []).filter((s) => s.optional));
  /** The ones still to earn, behind a button. */
  protected readonly rest = signal(false);
  protected readonly progress = progress;
  protected readonly levelOf = levelOf;
  protected readonly signs = signs;
  protected readonly badgePoints = pointsText;
  protected readonly texts = BADGE_TEXTS;
  protected readonly streakTexts = STREAK_TEXTS;
  protected readonly sections = SECTION_NAMES;
  protected readonly crestName = (level: number) => CREST_NAMES[level - 1] ?? '';
  protected readonly pointsText = (n: number) => plural(n, 'badges.pointCount');

  protected readonly picked = signal<Badge | null>(null);
  protected readonly open = signal(false);
  protected readonly setting = signal(false);
  protected readonly form = new Submit();
  /** The streak tapped last, drawn anew. */
  protected readonly redrawn = signal<Record<string, number>>({});

  protected show(b: Badge) {
    this.picked.set(b);
    this.open.set(true);
  }

  protected stateOf(b: Badge): string {
    const names = this.texts[b.id].levels;
    if (names) return levelText(b, names);
    return levelOf(b) ? '' : this.texts[b.id].how;
  }

  protected monthsText(s: Streak): string {
    return s.done
      ? `${plural(s.done, 'badges.monthCount')} ${this.streakTexts[s.id].of}`
      : tr('badges.streakNone');
  }

  /** Streaks shown with all their years, not only the last ones. */
  protected readonly whole = signal<Record<string, boolean>>({});
  protected readonly months = (s: Streak) => drawnMonths(s, this.whole()[s.id]);

  protected toggleWhole(s: Streak) {
    this.whole.update((all) => ({ ...all, [s.id]: !all[s.id] }));
  }

  protected redraw(s: Streak) {
    this.redrawn.update((all) => ({ ...all, [s.id]: (all[s.id] ?? 0) + 1 }));
  }

  protected async choose(s: Streak, on: boolean) {
    const streaks = this.optional()
      .filter((x) => (x.id === s.id ? on : x.on))
      .map((x) => x.id);
    await this.save({ streaks });
  }

  protected async hide(off: boolean) {
    if (!(await this.save({ off }))) return;
    this.setting.set(false);
    void this.features.load();
  }

  private async save(prefs: { off?: boolean; streaks?: string[] }): Promise<boolean> {
    const ok = await this.form.run(() => this.api.patch('badges/prefs', prefs));
    this.data.reload();
    return ok;
  }
}
