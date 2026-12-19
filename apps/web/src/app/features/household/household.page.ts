import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { Api, errorText, get } from '../../core/api';
import { Auth, type Role } from '../../core/auth';
import { urlState } from '../../core/url-state';
import {
  Actions,
  Avatar,
  Button,
  Card,
  Choices,
  DayPipe,
  Details,
  Dialog,
  Icon,
  MoneyPipe,
  Notice,
  PageHeader,
  Pill,
  Skeleton,
  UiInput,
} from '../../ui';
import { HiddenCard } from './hidden-card';
import { InviteDialog } from './invite-dialog';
import {
  type Level,
  LEVEL_NAMES,
  type Overview,
  type Person,
  type Preview,
  ROLE_CAN,
  ROLE_NAMES,
  seesLine,
  type Visibility,
} from './model';
import { VisibilityCard } from './visibility-card';

@Component({
  selector: 'app-household-page',
  imports: [
    Actions,
    Avatar,
    Button,
    Card,
    Choices,
    DayPipe,
    Details,
    Dialog,
    HiddenCard,
    Icon,
    InviteDialog,
    MoneyPipe,
    Notice,
    PageHeader,
    Pill,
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
  private readonly invite = viewChild.required(InviteDialog);
  protected readonly state = urlState({ podglad: '' });
  protected readonly overview = get<Overview>(() => ({ url: 'household' }));
  protected readonly visibility = get<Visibility>(() => ({ url: 'household/visibility' }));
  protected readonly owner = computed(() => this.auth.user()?.role === 'owner');
  protected readonly roleNames = ROLE_NAMES;
  protected readonly roleCan = ROLE_CAN;
  protected readonly levelNames = LEVEL_NAMES;
  protected readonly roles = Object.entries(ROLE_NAMES).map(([value, label]) => ({
    value: value as Role,
    label,
  }));
  protected readonly inviting = signal(false);
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);
  protected readonly revoking = signal<Person | null>(null);
  protected readonly confirm = signal(false);

  protected readonly previewId = computed(() => Number(this.state().podglad) || null);
  protected readonly preview = get<Preview>(() => {
    const id = this.previewId();
    return id && this.owner() ? { url: `household/members/${id}/preview` } : undefined;
  });
  protected readonly shown = computed(() => (this.preview.hasValue() ? this.preview.value() : undefined));
  protected readonly groups = computed(() => {
    const p = this.shown();
    const of = (l: Level) => p?.accounts.filter((a) => a.level === l) ?? [];
    return [
      { level: 'full' as const, heading: 'W całości', items: of('full') },
      { level: 'balance' as const, heading: 'Tylko saldo', items: of('balance') },
      { level: 'hidden' as const, heading: 'Nie widzi', items: of('hidden') },
    ];
  });

  protected readonly defaults = [
    { value: 'full' as Level, label: 'Pełny podgląd', note: 'Domownicy widzą saldo i transakcje' },
    { value: 'balance' as Level, label: 'Tylko saldo', note: 'Domownicy widzą saldo, bez transakcji' },
    { value: 'hidden' as Level, label: 'Ukryte', note: 'Widzisz je tylko Ty' },
  ];
  protected readonly defaultLevel = linkedSignal<Level>(() => this.overview.value()?.defaultLevel ?? 'full');

  protected sees(p: Person): string {
    if (p.disabled) return 'Nic, nie ma dostępu';
    const v = this.visibility.value();
    return v ? seesLine(v.accounts, p.id) : '';
  }

  protected openInvite() {
    this.invite().reset();
    this.inviting.set(true);
  }

  protected reloadAll() {
    this.overview.reload();
    this.visibility.reload();
    if (this.previewId()) this.preview.reload();
  }

  protected async setRole(p: Person, select: HTMLSelectElement) {
    const role = select.value as Role;
    const ok = await this.act(
      () => this.api.patch(`household/members/${p.id}`, { role }),
      `${p.name}: ${ROLE_NAMES[role]}.`,
    );
    if (!ok) select.value = p.role;
  }

  protected async revoke() {
    const p = this.revoking();
    if (!p) return;
    this.confirm.set(false);
    await this.act(() => this.api.post(`household/members/${p.id}/revoke`), `${p.name} nie ma już dostępu.`);
    if (this.previewId() === p.id) this.state.set({ podglad: '' });
  }

  protected async restore(p: Person) {
    await this.act(() => this.api.post(`household/members/${p.id}/restore`), `${p.name} znowu ma dostęp.`);
  }

  protected async cancelInvite(id: number) {
    await this.act(
      () => this.api.delete(`household/invites/${id}`),
      'Zaproszenie cofnięte. Link już nie działa.',
    );
  }

  protected async saveDefault(level: Level) {
    this.defaultLevel.set(level);
    await this.act(() => this.api.put('household/default', { defaultLevel: level }), 'Zapisane.');
  }

  protected showPreview(p: Person) {
    this.state.set({ podglad: this.previewId() === p.id ? '' : String(p.id) });
  }

  private async act(work: () => Promise<unknown>, done: string): Promise<boolean> {
    let ok = true;
    try {
      await work();
      this.message.set({ kind: 'success', text: done });
    } catch (e) {
      ok = false;
      this.message.set({ kind: 'error', text: errorText(e) });
    }
    this.reloadAll();
    return ok;
  }
}
