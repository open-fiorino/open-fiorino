import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Header } from '../../shell/header';
import { BADGE_VIEWS } from '../../shell/nav';
import { Button, Card, Check, DayPipe, Field, LinkBox, Notice, Skeleton, UiInput } from '../../ui';
import { AppInviteDialog } from './app-invite-dialog';
import { BadgeSign } from './badge-sign';
import { PersonCard } from './person-card';
import {
  type Group,
  MAX_TOP,
  pickable,
  profileLink,
  type ProfileSettings,
  type ShownBadge,
  signed,
  toggled,
} from './public-model';
import { StreakList } from './streak-list';
import { BADGE_TEXTS } from './texts';

interface AppInvitesView {
  allowed: boolean;
  invites: { id: number; createdAt: string; expiresAt: string }[];
}

/** What others may see of the person, the link to it, and invitations to the app. Each change is kept at once. */
@Component({
  selector: 'app-profile-page',
  imports: [
    AppInviteDialog,
    BadgeSign,
    Button,
    Card,
    Check,
    DayPipe,
    Failure,
    Field,
    FormsModule,
    Header,
    LinkBox,
    Notice,
    PersonCard,
    Skeleton,
    StreakList,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.css',
})
export class ProfilePage {
  private readonly api = inject(Api);
  protected readonly views = BADGE_VIEWS;
  protected readonly data = get<ProfileSettings>(() => ({ url: 'profile' }));
  protected readonly settings = latest(this.data);
  protected readonly invites = get<AppInvitesView>(() => ({ url: 'profile/invites' }));
  protected readonly texts = BADGE_TEXTS;
  protected readonly signed = signed;
  protected readonly note = signal<Note | null>(null);
  protected readonly busy = signal(false);
  protected readonly inviting = signal(false);
  protected readonly max = MAX_TOP;

  protected readonly groups: { id: Group; label: string }[] = [
    { id: 'crest', label: tr('badges.showCrest') },
    { id: 'badges', label: tr('badges.mine') },
    { id: 'homeBadges', label: tr('badges.showHome') },
    { id: 'streaks', label: tr('badges.streaks') },
  ];
  protected readonly nickname = linkedSignal(() => this.settings()?.nickname ?? '');
  protected readonly choices = computed(() => {
    const s = this.settings();
    return s ? pickable(s) : [];
  });
  /** Those picked that others see now: a group switched off keeps its picks. */
  protected readonly picked = computed(() => this.choices().filter((b) => this.isTop(b)).length);
  protected readonly address = computed(() => {
    const link = this.settings()?.link;
    return link ? profileLink(location.origin, link.link) : '';
  });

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

  protected makeLink() {
    return this.run(() => this.api.post<ProfileSettings>('profile/link'));
  }

  protected removeLink() {
    return this.run(() => this.api.delete<ProfileSettings>('profile/link'));
  }

  protected async cancel(id: number) {
    await attempt(this.note, () => this.api.delete(`profile/invites/${id}`), tr('badges.inviteTakenBack'));
    this.invites.reload();
  }

  protected invited() {
    this.invites.reload();
    this.data.reload();
  }

  private async run(work: () => Promise<ProfileSettings>) {
    this.note.set(null);
    this.busy.set(true);
    const ok = await attempt(this.note, async () => this.settings.set(await work()));
    this.busy.set(false);
    return ok;
  }
}
