import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Auth } from '../../core/auth';
import { Passkeys } from '../../core/passkeys';
import { SignInWays } from '../../core/sign-in-ways';
import { Submit } from '../../core/submit';
import { Actions, Button, Field, Form, Picture, Segmented, UiInput, Logo } from '../../ui';
import { PasskeyButton } from './passkey-button';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

@Component({
  selector: 'app-auth-page',
  imports: [
    Logo,
    TranslocoPipe,
    Actions,
    Button,
    Field,
    Form,
    FormsModule,
    PasskeyButton,
    Picture,
    Segmented,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <div class="brand">
        <ui-logo /><span>{{ 'common.brand' | transloco }}</span>
      </div>
      <div class="enter">
        <h1>{{ register() ? ('auth.createAccount' | transloco) : ('auth.signIn' | transloco) }}</h1>
        @if (signup.value()?.open && !askCode() && ways.on('password')) {
          <ui-segmented [label]="'auth.whatToDo' | transloco" [options]="kinds" [(value)]="kind" />
        }
        @if (ways.on('password')) {
          <form [uiForm]="form" (submitted)="submit()">
            @if (register()) {
              <ui-field [label]="'auth.firstName' | transloco"
                ><input uiInput name="name" autocomplete="given-name" required [(ngModel)]="name"
              /></ui-field>
            }
            @if (askCode()) {
              <p>{{ 'auth.codeIntro' | transloco }}</p>
              <ui-field [label]="'auth.code' | transloco" [hint]="'auth.codeHint' | transloco">
                <input
                  uiInput
                  name="code"
                  autocomplete="one-time-code"
                  inputmode="numeric"
                  maxlength="20"
                  required
                  [(ngModel)]="code"
                />
              </ui-field>
            } @else {
              <ui-field [label]="'common.email' | transloco">
                <input
                  uiInput
                  type="email"
                  name="email"
                  autocomplete="username"
                  required
                  [(ngModel)]="email"
                />
              </ui-field>
              <ui-field
                [label]="'common.password' | transloco"
                [hint]="register() ? ('auth.passwordHint' | transloco) : ''"
              >
                <input
                  uiInput
                  type="password"
                  name="password"
                  required
                  [autocomplete]="register() ? 'new-password' : 'current-password'"
                  [(ngModel)]="password"
                />
              </ui-field>
            }
            <ui-actions class="wide"
              ><button uiButton [busy]="form.busy()">
                {{ register() ? ('auth.createAccount' | transloco) : ('auth.signIn' | transloco) }}
              </button>
              @if (askCode()) {
                <button uiButton="secondary" type="button" (click)="leaveCode()">
                  {{ 'auth.back' | transloco }}
                </button>
              }
            </ui-actions>
          </form>
        }
        @if (passkeys.on() && !register() && !askCode()) {
          <app-passkey-button
            [main]="!ways.on('password')"
            [label]="'auth.passkeySignIn' | transloco"
            [work]="withPasskey"
          />
        }
        <p class="meta">
          {{ 'auth.privacyNote' | transloco }}
        </p>
      </div>
    </main>
    <aside aria-hidden="true">
      <p>{{ 'auth.tagline' | transloco }}</p>
      <ui-picture [of]="{ kind: 'pillars', white: true }" />
    </aside>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      min-height: 100dvh;
      background: var(--card);
    }
    main {
      display: flex;
      flex-direction: column;
      gap: 24px;
      padding: 28px clamp(16px, 4vw, 48px);
    }
    .enter {
      display: flex;
      flex-direction: column;
      gap: 18px;
      width: min(400px, 100%);
      margin: auto;
    }
    aside {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 32px;
      margin: 12px 12px 12px 0;
      padding: clamp(28px, 4vw, 56px);
      border-radius: var(--radius-l);
      background: var(--neon);
      color: var(--on-neon);
    }
    aside p {
      max-width: 14ch;
      font-size: var(--type-section);
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: var(--tight-display);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: var(--type-xl);
      font-weight: 500;
      letter-spacing: var(--tight);
    }
    @media (max-width: 860px) {
      :host {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr);
      }
      aside {
        order: -1;
        height: 72px;
        background: var(--neon-band);
        margin: 8px 8px 0;
        padding: 0;
        border-radius: var(--radius);
      }
      aside > * {
        display: none;
      }
      .enter {
        margin: 12px auto auto;
      }
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin-top: 4px;
    }
  `,
})
export class AuthPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  protected readonly form = new Submit();
  /** Address to go back to, from the query string. */
  readonly next = input<string>();
  /** `nowe` opens the form on a new account, as the welcome page links it. */
  readonly account = input<string>();
  protected readonly kinds = [
    { value: 'login' as const, label: tr('auth.haveAccount') },
    { value: 'register' as const, label: tr('auth.newAccount') },
  ];
  protected readonly ways = inject(SignInWays);
  protected readonly passkeys = inject(Passkeys);
  protected readonly signup = this.ways.server;
  /** The very first visit, or a link from the welcome page, starts with creating the account. */
  protected readonly kind = linkedSignal<'login' | 'register'>(() =>
    this.signup.hasValue() &&
    this.signup.value().open &&
    (this.signup.value().first || this.account() === 'new')
      ? 'register'
      : 'login',
  );
  protected readonly register = computed(() => this.kind() === 'register');
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly code = signal('');
  protected readonly askCode = signal(false);

  constructor() {
    // Whether new accounts are taken may have changed since the last visit.
    if (this.signup.hasValue()) this.signup.reload();
  }

  protected async submit() {
    const data = {
      email: this.email().trim(),
      password: this.password(),
      ...(this.register() && { name: this.name().trim() }),
      ...(this.askCode() && { code: this.code().trim() }),
    };
    let entered = false;
    if (!(await this.form.run(async () => (entered = await this.auth.enter(this.kind(), data))))) return;
    if (!entered) {
      this.askCode.set(true);
      return;
    }
    await this.router.navigateByUrl(this.register() ? '/start' : this.back());
  }

  protected readonly withPasskey = async () => {
    await this.auth.withPasskey();
    await this.router.navigateByUrl(this.back());
  };

  /** Where the person was going; only a page of this app. */
  private back(): string {
    const next = this.next();
    return next?.startsWith('/') && !next.startsWith('//') ? next : '/';
  }

  protected leaveCode() {
    this.askCode.set(false);
    this.code.set('');
    this.password.set('');
    this.form.reset();
  }
}
