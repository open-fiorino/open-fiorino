import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import { Button, Card, DayPipe, Dialog, Empty, Icon, Notice, Picture, Skeleton } from '../../ui';
import { BadgeSign } from './badge-sign';
import {
  type CrestOn,
  type CrestView,
  crestName,
  type Moment,
  ruleLine,
  RULES,
  sentence,
  signs,
} from './model';
import { BadgeSigns } from './signs';
import { MOMENT_TEXTS, momentName } from './texts';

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

  /** A rule or moment the dashboard asked to open, by key. */
  private readonly url = urlState({ open: '' });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      const key = this.url().open;
      if (!key || !this.view()) return;
      this.opened.update((all) => ({ ...all, [key]: true }));
      this.redraw(key);
      afterNextRender(
        () => {
          const button = this.host.querySelector<HTMLElement>(
            `[aria-controls="why-${key}"], [aria-controls="how-${key}"]`,
          );
          button?.scrollIntoView({ block: 'center' });
          button?.focus({ preventScroll: true });
        },
        { injector: this.injector },
      );
      this.url.set({ open: '' });
    });
    void this.badgeSigns.load(true);
  }

  protected readonly badgeSigns = inject(BadgeSigns);
  protected readonly back = signal(false);
  protected readonly setting = signal(false);
  protected readonly form = new Submit();
  protected async showSigns() {
    const ok = await this.form.run(() => this.badgeSigns.show());
    this.back.set(ok);
  }
  protected async hide(off: boolean) {
    const ok = await this.form.run(() => this.api.patch('badges/prefs', { off }));
    this.data.reload();
    if (!ok) return;
    this.setting.set(false);
    void this.features.load();
  }
}
