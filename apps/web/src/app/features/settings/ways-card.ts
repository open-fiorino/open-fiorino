import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Failure } from '../../core/failure';
import { Passkeys } from '../../core/passkeys';
import { Provider } from '../../core/provider';
import { SignInWays } from '../../core/sign-in-ways';
import { Submit } from '../../core/submit';
import { Button, DayPipe, Field, Form, Notice, Skeleton, UiInput } from '../../ui';
import { PasskeyButton } from '../auth/passkey-button';
import { ProviderButton } from '../auth/provider-button';

interface Passkey {
  id: number;
  name: string;
  createdAt: string;
  usedAt: string | null;
}

/** An account at the provider. */
interface Account {
  id: number;
  shown: string;
  createdAt: string;
}

/** Every way this person can sign in: the password, passkeys and the provider. The last one stays, as the server says. */
@Component({
  selector: 'app-ways-card',
  imports: [
    Failure,
    Button,
    DayPipe,
    Field,
    Form,
    FormsModule,
    Notice,
    PasskeyButton,
    ProviderButton,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      @if (passkeys.on()) {
        <p class="meta">{{ 'settings.passkeyLead' | transloco }}</p>
      }
      @if (mine.error()) {
        <app-failure small [of]="mine" />
      } @else if (!mine.hasValue()) {
        <ui-skeleton />
      } @else {
        <ul class="rows">
          @if (ways.on('password')) {
            <li>
              <span>
                <strong>{{ 'common.password' | transloco }}</strong>
                <span class="meta">{{
                  (password() ? 'settings.passwordSet' : 'settings.passwordMissing') | transloco
                }}</span>
              </span>
              <span class="do">
                <button uiButton="secondary" [small]="true" type="button" (click)="changePassword.emit()">
                  {{ (password() ? 'common.change' : 'settings.setPassword') | transloco }}
                </button>
                @if (mine.value()!.methods.length > 1 && password()) {
                  <button
                    uiButton="danger"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'settings.removePassword' | transloco"
                    (click)="remove('auth/password')"
                  >
                    {{ 'common.remove' | transloco }}
                  </button>
                }
              </span>
            </li>
          }
          @for (k of keys.value() ?? []; track k.id) {
            <li>
              @if (renaming() === k.id) {
                <form class="inline" [uiForm]="form" (submitted)="rename(k.id)">
                  <ui-field [label]="'settings.passkeyName' | transloco"
                    ><input uiInput name="name" required maxlength="60" [(ngModel)]="name"
                  /></ui-field>
                  <button uiButton="secondary" [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
                </form>
              } @else {
                <span>
                  <strong>{{ k.name }}</strong>
                  <span class="meta"
                    >{{ 'settings.passkeyAdded' | transloco: { day: k.createdAt | day } }},
                    {{
                      k.usedAt
                        ? ('settings.passkeyUsed' | transloco: { day: k.usedAt | day })
                        : ('settings.passkeyNotUsed' | transloco)
                    }}</span
                  >
                </span>
                <span class="do">
                  <button
                    uiButton="secondary"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'settings.renamePasskey' | transloco: { name: k.name }"
                    (click)="startRenaming(k)"
                  >
                    {{ 'settings.rename' | transloco }}
                  </button>
                  <button
                    uiButton="danger"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'settings.removePasskey' | transloco: { name: k.name }"
                    (click)="remove('auth/passkeys/' + k.id)"
                  >
                    {{ 'common.remove' | transloco }}
                  </button>
                </span>
              }
            </li>
          }
          @for (a of accounts.value() ?? []; track a.id) {
            <li>
              <span>
                <strong>{{ provider.name() }}</strong>
                <span class="meta"
                  >{{ a.shown }},
                  {{ 'settings.providerConnected' | transloco: { day: a.createdAt | day } }}</span
                >
              </span>
              <span class="do">
                <button
                  uiButton="danger"
                  [small]="true"
                  type="button"
                  [attr.aria-label]="'settings.disconnectProvider' | transloco: { name: a.shown }"
                  (click)="remove('auth/oidc/' + a.id)"
                >
                  {{ 'settings.disconnect' | transloco }}
                </button>
              </span>
            </li>
          }
        </ul>
        @if (provider.problem(problem()); as said) {
          <ui-notice [kind]="problem() === 'cancelled' ? 'info' : 'error'">{{ said }}</ui-notice>
        }
        @if (renaming() === null) {
          <form [uiForm]="form"></form>
        }
        @if (passkeys.on()) {
          <app-passkey-button main [label]="'settings.addPasskey' | transloco" [work]="add" />
        }
        @if (provider.name() && !accounts.value()?.length) {
          <app-provider-button
            why="connect"
            next="/settings/account?open=ways"
            [main]="!passkeys.on()"
            [label]="'settings.connectProvider' | transloco: { name: provider.name() }"
          />
        }
      }
    </div>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 14px;
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
    }
    li > span:first-child {
      display: flex;
      flex: 1 1 180px;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .do {
      display: flex;
      gap: 8px;
    }
    li:last-child {
      border-bottom: 0;
    }
    form.inline {
      width: 100%;
    }
    form.inline > button {
      min-height: 54px;
    }
    form:empty {
      display: none;
    }
  `,
})
export class WaysCard {
  private readonly api = inject(Api);
  protected readonly ways = inject(SignInWays);
  protected readonly passkeys = inject(Passkeys);
  protected readonly provider = inject(Provider);
  /** How a trip to the provider ended, when not with a connection. */
  readonly problem = input('');
  /** The password has a window of its own. */
  readonly changePassword = output();
  protected readonly form = new Submit();
  /** The ways this person has now. */
  protected readonly mine = get<{ methods: string[] }>(() => ({ url: 'auth/confirm' }));
  protected readonly password = computed(
    () => this.mine.hasValue() && this.mine.value()!.methods.includes('password'),
  );
  protected readonly keys = get<Passkey[]>(() => (this.passkeys.on() ? { url: 'auth/passkeys' } : undefined));
  protected readonly accounts = get<Account[]>(() =>
    this.provider.name() ? { url: 'auth/oidc' } : undefined,
  );
  protected readonly renaming = signal<number | null>(null);
  protected readonly name = signal('');

  protected readonly add = async () => {
    const made = await this.passkeys.make<Passkey>('auth/passkeys');
    this.form.reset();
    this.refresh();
    this.startRenaming(made);
  };

  protected startRenaming(k: Passkey) {
    this.form.reset();
    this.name.set(k.name);
    this.renaming.set(k.id);
  }

  protected async rename(id: number) {
    const body = { name: this.name().trim() };
    if (!(await this.form.run(() => this.api.patch(`auth/passkeys/${id}`, body)))) return;
    this.renaming.set(null);
    this.keys.reload();
  }

  protected async remove(url: string) {
    this.renaming.set(null);
    if (await this.form.run(() => this.api.delete(url))) this.refresh();
  }

  private refresh() {
    this.keys.reload();
    this.accounts.reload();
    this.mine.reload();
  }
}
