import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Header } from '../../shell/header';
import { Card, Check, Field, Notice, Skeleton, UiInput } from '../../ui';
import { BadgeSign } from './badge-sign';
import { PersonCard } from './person-card';
import {
  type Group,
  IN_INVITATION,
  MAX_TOP,
  pickable,
  type ProfileSettings,
  type ShownBadge,
  signed,
  toggled,
} from './public-model';
import { momentName } from './texts';

/** What an invitation to a home shows of the person who sends it. Each change is kept at once. */
@Component({
  selector: 'app-profile-page',
  imports: [
    BadgeSign,
    Card,
    Check,
    Failure,
    Field,
    FormsModule,
    Header,
    Notice,
    PersonCard,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.css',
})
export class ProfilePage {
  private readonly api = inject(Api);
  protected readonly data = get<ProfileSettings>(() => ({ url: 'profile' }));
  protected readonly settings = latest(this.data);
  protected readonly momentName = momentName;
  protected readonly signed = signed;
  protected readonly note = signal<Note | null>(null);
  protected readonly busy = signal(false);
  protected readonly max = MAX_TOP;
  protected readonly limit = IN_INVITATION;

  protected readonly groups: { id: Group; label: string }[] = [
    { id: 'crest', label: tr('badges.showCrest') },
    { id: 'badges', label: tr('badges.mine') },
    { id: 'homeBadges', label: tr('badges.showHome') },
  ];
  protected readonly nickname = linkedSignal(() => this.settings()?.nickname ?? '');
  protected readonly choices = computed(() => {
    const s = this.settings();
    return s ? pickable(s) : [];
  });
  /** Those picked that others see now: a group switched off keeps its picks. */
  protected readonly picked = computed(() => this.choices().filter((b) => this.isTop(b)).length);

  protected isTop = (b: ShownBadge): boolean => !!this.settings()?.top.includes(b.id);

  protected change(patch: Partial<ProfileSettings>) {
    return this.run(() => this.api.patch<ProfileSettings>('profile', patch));
  }

  /** A switch goes back when the change was not kept. */
  protected async show(group: Group, on: boolean, box: Check) {
    // Going back says so too.
    if (on === this.settings()?.[group]) return;
    if (!(await this.change({ [group]: on }))) box.checked.set(!on);
  }

  protected rename() {
    if (this.nickname().trim() !== this.settings()?.nickname) void this.change({ nickname: this.nickname() });
  }

  protected pick(b: ShownBadge) {
    const shown = this.choices().map((x) => x.id);
    const top = toggled(
      (this.settings()?.top ?? []).filter((id) => shown.includes(id)),
      b.id,
    );
    if (top) void this.change({ top });
  }

  private async run(work: () => Promise<ProfileSettings>) {
    this.note.set(null);
    this.busy.set(true);
    const ok = await attempt(this.note, async () => this.settings.set(await work()));
    this.busy.set(false);
    return ok;
  }
}
