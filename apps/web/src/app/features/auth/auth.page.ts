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
import { Actions, Art, Button, Field, Form, Segmented, UiInput } from '../../ui';

@Component({
  selector: 'app-auth-page',
  imports: [Actions, Art, Button, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <div class="brand"><img src="favicon.svg" width="32" height="32" alt="" /><span>Bilans</span></div>
      <div class="enter">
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
      </div>
    </main>
    <aside aria-hidden="true">
      <p>Odkładacie, inwestujecie, spłacacie. Wszystko w jednym miejscu.</p>
      <div class="pictures">
        <ui-art name="saving" data-pillar="saving" />
        <ui-art name="investing" data-pillar="investing" />
        <ui-art name="debts" data-pillar="debts" />
      </div>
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
    .pictures {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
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
    { value: 'login' as const, label: 'Mam konto' },
    { value: 'register' as const, label: 'Nowe konto' },
  ];
  protected readonly signup = get<{ open: boolean; first: boolean }>(() => ({ url: 'auth/signup' }));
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
    const next = this.next();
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
