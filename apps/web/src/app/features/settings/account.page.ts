import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Features } from '../../core/features';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Confirm } from '../../core/confirm';
import { tr } from '../../core/i18n';
import { SignInWays } from '../../core/sign-in-ways';
import { urlState } from '../../core/url-state';
import { Header } from '../../shell/header';
import { Card, Dialog, Icon, type IconName, plural } from '../../ui';
import { AgentAccess } from './agent-access';
import { AgentTokens } from './agent-tokens';
import { EmailCard } from './email-card';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { RemoveAccount } from './remove-account';
import { SessionsCard } from './sessions-card';
import { TwoFactorCard } from './two-factor-card';
import { WaysCard } from './ways-card';

type Window = 'email' | 'ways' | 'password' | 'two-step' | 'devices' | 'agent' | 'remove';

/** Windows that only list; a key of an agent asks for the proof when it is made. */
const FREE = new Set<string>(['devices', 'agent']);

interface Entry {
  id: Window;
  icon: IconName;
  label: string;
  state: string;
}

/** The signed-in person: a list of what can be changed, each in a window of its own (`?open=password`). */
@Component({
  selector: 'app-account-page',
  imports: [
    AgentAccess,
    Card,
    Dialog,
    EmailCard,
    Header,
    Icon,
    PasswordCard,
    ProfileCard,
    RemoveAccount,
    SessionsCard,
    TranslocoPipe,
    TwoFactorCard,
    WaysCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'settings.yourAccount' | transloco" />
      <app-profile-card />
      <ui-card>
        <ul class="rows entries">
          @for (e of entries(); track e.id) {
            <li class="whole">
              <ui-icon [name]="e.icon" />
              <span>
                <button class="open" type="button" aria-haspopup="dialog" (click)="show(e.id)">
                  {{ e.label }}
                </button>
                <span class="meta">{{ e.state }}</span>
              </span>
              <ui-icon name="right" [size]="18" />
            </li>
          }
          @if (auth.canImport()) {
            <li class="whole">
              <ui-icon name="download" />
              <span>
                <a class="open" href="/api/account/export" download>{{
                  'settings.downloadData' | transloco
                }}</a>
                <span class="meta">{{
                  (budgeting() ? 'settings.downloadDataText' : 'settings.downloadDataTextPlain') | transloco
                }}</span>
              </span>
            </li>
          }
          <li class="whole">
            <ui-icon name="trash" />
            <span>
              <button class="open" type="button" aria-haspopup="dialog" (click)="show('remove')">
                {{ 'settings.removeAccount' | transloco }}
              </button>
              <span class="meta">{{
                (budgeting() ? 'settings.removeAccountText' : 'settings.removeAccountTextPlain') | transloco
              }}</span>
            </span>
            <ui-icon name="right" [size]="18" />
          </li>
        </ul>
      </ui-card>
      <p class="meta">
        {{ (auth.canImport() ? 'settings.dataLead' : 'settings.dataLeadViewer') | transloco }}
      </p>
    </div>

    <ui-dialog
      [heading]="'common.email' | transloco"
      [open]="at('email')"
      (openChange)="turn('email', $event)"
    >
      <app-email-card />
    </ui-dialog>
    <ui-dialog
      [heading]="'settings.ways' | transloco"
      [open]="at('ways')"
      (openChange)="turn('ways', $event)"
    >
      <app-ways-card [problem]="url().problem" (changePassword)="show('password')" />
    </ui-dialog>
    <ui-dialog
      [heading]="'common.password' | transloco"
      [open]="at('password')"
      (openChange)="turn('password', $event)"
    >
      <app-password-card />
    </ui-dialog>
    <ui-dialog
      [heading]="'settings.twoFactor' | transloco"
      [open]="at('two-step')"
      (openChange)="turn('two-step', $event)"
    >
      <app-two-factor-card />
    </ui-dialog>
    <ui-dialog
      [heading]="'settings.devices' | transloco"
      [open]="at('devices')"
      (openChange)="turn('devices', $event)"
    >
      <app-sessions-card />
    </ui-dialog>
    <ui-dialog
      [heading]="'settings.agent' | transloco"
      [open]="at('agent')"
      (openChange)="turn('agent', $event)"
    >
      <app-agent-access />
    </ui-dialog>
    <ui-dialog
      [heading]="'settings.confirmRemoveAccount' | transloco"
      [open]="at('remove')"
      (openChange)="turn('remove', $event)"
    >
      <app-remove-account (closed)="show('')" />
    </ui-dialog>
  `,
  styles: `
    .entries {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 56px;
      padding: 10px 0;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border-bottom: 0;
    }
    li > ui-icon {
      flex: none;
      color: var(--text-2);
    }
    li > span {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .open.open {
      font-weight: 500;
    }
  `,
})
export class AccountPage {
  protected readonly auth = inject(Auth);
  protected readonly budgeting = inject(Features).budgeting;
  protected readonly url = urlState<{ open: string; problem: string }>({ open: '', problem: '' });
  private readonly confirm = inject(Confirm);
  private readonly sessions = get<unknown[]>(() => ({ url: 'auth/sessions' }));

  private readonly agents = inject(AgentTokens).count;

  private readonly ways = inject(SignInWays);
  /** A list of ways makes sense only when there is more than the password. */
  private readonly onlyPassword = computed(
    () =>
      !this.ways.server.hasValue() || this.ways.server.value()!.methods.every((m) => m.name === 'password'),
  );

  private readonly wayNames = computed(() =>
    this.ways.server
      .value()!
      .methods.map((m) => m.label ?? tr(m.name === 'password' ? 'common.password' : 'settings.passkeys'))
      .join(', '),
  );

  protected readonly entries = computed<Entry[]>(() => {
    const u = this.auth.user();
    return [
      { id: 'email', icon: 'mail', label: tr('common.email'), state: u?.email ?? '' },
      this.onlyPassword()
        ? { id: 'password', icon: 'key', label: tr('common.password'), state: tr('settings.changePassword') }
        : { id: 'ways', icon: 'key', label: tr('settings.ways'), state: this.wayNames() },
      {
        id: 'two-step',
        icon: 'lock',
        label: tr('settings.twoFactor'),
        state: u?.twoFactor ? tr('settings.statusOn') : tr('settings.twoFactorAdvice'),
      },
      {
        id: 'devices',
        icon: 'phone',
        label: tr('settings.devices'),
        state: plural(this.sessions.value()?.length ?? 1, 'settings.deviceCount'),
      },
      {
        id: 'agent',
        icon: 'code',
        label: tr('settings.agent'),
        state: this.agents() ? plural(this.agents(), 'settings.activeTokens') : tr('settings.noAgent'),
      },
    ];
  });

  /** The window whose action the person has proved to be theirs to do. */
  private readonly proved = signal('');
  protected at = (w: Window) => this.url().open === w && (FREE.has(w) || this.proved() === w);
  constructor() {
    // The proof comes before the form, also when the window is opened by its address.
    effect(() => {
      const w = this.url().open;
      if (!w || FREE.has(w)) return;
      untracked(async () => {
        const yes = await this.confirm.ask().catch(() => false);
        if (this.url().open !== w) return;
        if (yes) this.proved.set(w);
        else this.show('');
      });
    });
  }

  protected show(w: Window | '') {
    this.proved.set('');
    this.url.set({ open: w, problem: '' });
  }
  /** A window that closes must not close the one opened after it. */
  protected turn(w: Window, open: boolean) {
    if (!open && this.at(w)) this.show('');
  }
}
