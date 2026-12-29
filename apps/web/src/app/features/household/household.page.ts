import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, get } from '../../core/api';
import { Auth, type Role } from '../../core/auth';
import { Confirm } from '../../core/confirm';
import { Failure } from '../../core/failure';
import { Features } from '../../core/features';
import { attempt, type Note, Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import {
  Actions,
  Avatar,
  Button,
  Card,
  Check,
  Choices,
  DayPipe,
  Details,
  Dialog,
  Form,
  Icon,
  MoneyPipe,
  Notice,
  Pill,
  Skeleton,
  UiInput,
  Empty,
} from '../../ui';
import { HiddenCard } from './hidden-card';
import { InviteDialog } from './invite-dialog';
import {
  type Level,
  type Overview,
  type Person,
  type Preview,
  ROLE_CAN,
  ROLE_CHOICES,
  ROLE_NAMES,
  seesLine,
  type Visibility,
} from './model';
import { VisibilityCard } from './visibility-card';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

@Component({
  selector: 'app-household-page',
  imports: [
    Empty,
    Failure,
    Header,
    HeaderAction,
    TranslocoPipe,
    Actions,
    Avatar,
    Button,
    Card,
    Check,
    Choices,
    DayPipe,
    Details,
    Dialog,
    Form,
    FormsModule,
    HiddenCard,
    Icon,
    InviteDialog,
    MoneyPipe,
    Notice,
    Pill,
    RouterLink,
    Skeleton,
    UiInput,
    VisibilityCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './household.page.html',
  styleUrl: './household.page.css',
})
export class HouseholdPage {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  /** Without a budget the preview shows jars only. */
  protected readonly budgeting = inject(Features).budgeting;
  private readonly invite = viewChild.required(InviteDialog);
  protected readonly state = urlState({ preview: '' });
  protected readonly overview = get<Overview>(() => ({ url: 'household' }));
  protected readonly adult = this.auth.adult;
  protected readonly visibility = get<Visibility>(() =>
    this.adult() ? { url: 'household/visibility' } : undefined,
  );
  protected readonly owner = computed(() => this.auth.user()?.role === 'owner');
  protected readonly roleNames = ROLE_NAMES;
  protected readonly roleCan = ROLE_CAN;
  protected readonly roles = ROLE_CHOICES;
  /** A child's role is the read-only one with the switch on. */
  protected readonly shownRole = (p: Person): Role => (p.role === 'child' ? 'viewer' : p.role);
  protected readonly inviteRole = (r: Role) =>
    r === 'child' ? `${ROLE_NAMES.child}, ${tr('household.childAccountInline')}` : ROLE_NAMES[r];
  protected readonly inviting = signal(false);
  protected readonly message = signal<Note | null>(null);
  protected readonly revoking = signal<Person | null>(null);
  protected readonly confirm = signal(false);
  private readonly proof = inject(Confirm);
  /** A child's new role waits for the administrator to confirm it. */
  protected readonly growing = signal<{ person: Person; role: Role; revert: () => void } | null>(null);
  protected readonly growOpen = signal(false);
  protected readonly growForm = new Submit();

  protected readonly previewId = computed(() => Number(this.state().preview) || null);
  protected readonly preview = get<Preview>(() => {
    const id = this.previewId();
    return id && this.owner() ? { url: `household/members/${id}/preview` } : undefined;
  });
  protected readonly shown = computed(() => (this.preview.hasValue() ? this.preview.value() : undefined));
  protected readonly groups = computed(() => {
    const p = this.shown();
    const of = (l: Level) => p?.accounts.filter((a) => a.level === l) ?? [];
    return [
      { level: 'full' as const, heading: tr('household.levelFull'), items: of('full') },
      { level: 'balance' as const, heading: tr('household.levelBalance'), items: of('balance') },
      { level: 'hidden' as const, heading: tr('household.levelNone'), items: of('hidden') },
    ];
  });

  protected readonly defaults = [
    { value: 'full' as Level, label: tr('household.fullView'), note: tr('household.fullViewNote') },
    { value: 'balance' as Level, label: tr('household.levelBalance'), note: tr('household.balanceNote') },
    { value: 'hidden' as Level, label: tr('household.hidden'), note: tr('household.hiddenNote') },
  ];
  protected readonly defaultLevel = linkedSignal<Level>(() => this.overview.value()?.defaultLevel ?? 'full');

  protected sees(p: Person): string {
    if (p.disabled) return tr('household.noAccessNote');
    const v = this.visibility.value();
    return v ? seesLine(v.accounts, p.id) : '';
  }

  protected openInvite() {
    this.invite().reset();
    this.inviting.set(true);
  }

  protected reloadAll() {
    this.overview.reload();
    if (this.adult()) this.visibility.reload();
    if (this.previewId()) this.preview.reload();
  }

  protected pickRole(p: Person, select: HTMLSelectElement) {
    return this.setRole(p, select.value as Role, () => (select.value = this.shownRole(p)));
  }

  /** `revert` puts the control back when the change did not happen. */
  protected async setRole(p: Person, role: Role, revert: () => void) {
    // A switch that goes back says so too.
    if (p.role === role) return;
    if (p.role === 'child' && role !== 'child') {
      if (!(await this.proof.ask())) return revert();
      this.growForm.reset();
      this.growing.set({ person: p, role, revert });
      this.growOpen.set(true);
      return;
    }
    const ok = await this.act(
      () => this.api.patch(`household/members/${p.id}`, { role }),
      `${p.name}: ${this.inviteRole(role)}.`,
    );
    if (!ok) revert();
  }

  protected async grow() {
    const g = this.growing();
    if (!g) return;
    const ok = await this.growForm.run(() =>
      this.api.patch(`household/members/${g.person.id}`, { role: g.role }),
    );
    if (!ok) return;
    this.growing.set(null);
    this.growOpen.set(false);
    this.message.set({ kind: 'success', text: `${g.person.name}: ${this.inviteRole(g.role)}.` });
    this.reloadAll();
  }

  protected keepChild(open: boolean) {
    this.growOpen.set(open);
    if (open) return;
    this.growing()?.revert();
    this.growing.set(null);
  }

  protected async revoke() {
    const p = this.revoking();
    if (!p) return;
    this.confirm.set(false);
    await this.act(
      () => this.api.post(`household/members/${p.id}/revoke`),
      tr('household.accessRevoked', { name: p.name }),
    );
    if (this.previewId() === p.id) this.state.set({ preview: '' });
  }

  protected async restore(p: Person) {
    await this.act(
      () => this.api.post(`household/members/${p.id}/restore`),
      tr('household.accessRestored', { name: p.name }),
    );
  }

  protected async cancelInvite(id: number) {
    await this.act(() => this.api.delete(`household/invites/${id}`), tr('household.inviteUndone'));
  }

  protected async saveDefault(level: Level) {
    this.defaultLevel.set(level);
    await this.act(
      () => this.api.put('household/default', { defaultLevel: level }),
      tr('common.changesSaved'),
    );
  }

  protected showPreview(p: Person) {
    this.state.set({ preview: this.previewId() === p.id ? '' : String(p.id) });
  }

  private async act(work: () => Promise<unknown>, done: string): Promise<boolean> {
    const ok = await attempt(this.message, work, done);
    this.reloadAll();
    return ok;
  }
}
