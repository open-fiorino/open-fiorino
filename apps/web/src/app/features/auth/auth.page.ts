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
import { errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Button, Card, Field, Notice, Segmented, UiInput } from '../../ui';

@Component({
  selector: 'app-auth-page',
  imports: [FormsModule, Button, Card, Field, UiInput, Notice, Segmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <div class="brand"><img src="favicon.svg" width="40" height="40" alt="" /><span>Bilans</span></div>
      <ui-card>
        <h1>{{ register() ? 'Załóż konto' : 'Zaloguj się' }}</h1>
        @if (signup.value()?.open) {
          <ui-segmented label="Co chcesz zrobić" [options]="kinds" [(value)]="kind" />
        }
        <form (ngSubmit)="submit()">
          @if (register()) {
            <ui-field label="Imię"
              ><input uiInput name="name" autocomplete="given-name" required [(ngModel)]="name"
            /></ui-field>
          }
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
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          <button uiButton [disabled]="busy()">{{ register() ? 'Załóż konto' : 'Zaloguj się' }}</button>
        </form>
        <p class="meta">
          Twoje dane zostają na tym serwerze. Na zewnątrz wysyłamy tylko zapytania o ceny akcji i kursy walut.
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
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 1.75rem;
      font-weight: 700;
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
  /** Address to go back to, from the query string. */
  readonly dalej = input<string>();
  protected readonly kinds = [
    { value: 'login' as const, label: 'Mam konto' },
    { value: 'register' as const, label: 'Nowe konto' },
  ];
  protected readonly signup = get<{ open: boolean; first: boolean }>(() => ({ url: 'auth/signup' }));
  /** The very first visit starts with creating the account. */
  protected readonly kind = linkedSignal<'login' | 'register'>(() =>
    this.signup.hasValue() && this.signup.value().first ? 'register' : 'login',
  );
  protected readonly register = computed(() => this.kind() === 'register');
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected async submit() {
    this.error.set('');
    this.busy.set(true);
    try {
      await this.auth.enter(this.kind(), {
        email: this.email().trim(),
        password: this.password(),
        ...(this.register() && { name: this.name().trim() }),
      });
      const next = this.dalej();
      const back = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
      await this.router.navigateByUrl(this.register() ? '/start' : back);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
