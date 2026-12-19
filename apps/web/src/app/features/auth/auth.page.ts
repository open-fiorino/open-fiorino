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
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Segmented, UiInput } from '../../ui';

@Component({
  selector: 'app-auth-page',
  imports: [Actions, Button, Card, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <div class="brand"><img src="favicon.svg" width="40" height="40" alt="" /><span>Bilans</span></div>
      <ui-card>
        <h1>{{ register() ? 'Załóż konto' : 'Zaloguj się' }}</h1>
        @if (signup.value()?.open && !askCode()) {
          <ui-segmented label="Co chcesz zrobić" [options]="kinds" [(value)]="kind" />
        }
        <form [uiForm]="form" (submitted)="submit()">
          @if (register()) {
            <ui-field label="Imię"
              ><input uiInput name="name" autocomplete="given-name" required [(ngModel)]="name"
            /></ui-field>
          }
          @if (askCode()) {
            <p>Hasło się zgadza. Wpisz kod z aplikacji do logowania albo jeden z kodów zapasowych.</p>
            <ui-field label="Kod z aplikacji" hint="6 cyfr albo kod zapasowy">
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
            <ui-field label="E-mail">
              <input uiInput type="email" name="email" autocomplete="username" required [(ngModel)]="email" />
            </ui-field>
            <ui-field label="Hasło" [hint]="register() ? 'Co najmniej 8 znaków' : ''">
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
              {{ register() ? 'Załóż konto' : 'Zaloguj się' }}
            </button>
            @if (askCode()) {
              <button uiButton="secondary" type="button" (click)="back()">Wróć</button>
            }
          </ui-actions>
        </form>
        <p class="meta">
          Twoje dane zostają na tym serwerze. Na zewnątrz wysyłamy tylko pytania o ceny i nazwy spółek, kursy
          walut i inflację, nigdy kwoty. Czat, jeśli administrator go włączy, najpierw prosi o zgodę.
        </p>
      </ui-card>
    </main>
  `,
  styles: `
    main {
      display: flex;
      flex-direction: column;
      gap: 24px;
      width: min(440px, 100%);
      min-height: 100dvh;
      margin: 0 auto;
      padding: clamp(24px, 10vh, 96px) 16px;
    }
    :host {
      display: block;
      min-height: 100dvh;
      background:
        radial-gradient(60% 60% at 95% 0, rgb(90 100 240 / 0.5), transparent 70%),
        radial-gradient(50% 50% at 70% 105%, rgb(214 110 60 / 0.42), transparent 70%),
        radial-gradient(45% 55% at 0 100%, rgb(170 60 140 / 0.4), transparent 70%), var(--night);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      color: #fff;
      font-family: var(--display);
      font-size: 1.75rem;
      font-weight: 700;
      letter-spacing: -0.03em;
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
  readonly dalej = input<string>();
  /** `nowe` opens the form on a new account, as the welcome page links it. */
  readonly konto = input<string>();
  protected readonly kinds = [
    { value: 'login' as const, label: 'Mam konto' },
    { value: 'register' as const, label: 'Nowe konto' },
  ];
  protected readonly signup = get<{ open: boolean; first: boolean }>(() => ({ url: 'auth/signup' }));
  /** The very first visit, or a link from the welcome page, starts with creating the account. */
  protected readonly kind = linkedSignal<'login' | 'register'>(() =>
    this.signup.hasValue() &&
    this.signup.value().open &&
    (this.signup.value().first || this.konto() === 'nowe')
      ? 'register'
      : 'login',
  );
  protected readonly register = computed(() => this.kind() === 'register');
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly code = signal('');
  protected readonly askCode = signal(false);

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
    const next = this.dalej();
    const back = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
    await this.router.navigateByUrl(this.register() ? '/start' : back);
  }

  protected back() {
    this.askCode.set(false);
    this.code.set('');
    this.password.set('');
    this.form.reset();
  }
}
