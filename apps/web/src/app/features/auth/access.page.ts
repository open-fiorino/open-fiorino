import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Empty, Field, Form, Skeleton, UiInput } from '../../ui';
import { Outside } from './outside';

/** The page behind a one-time link from the administrator of the server: a password, and the person is in. */
@Component({
  selector: 'app-access-page',
  imports: [
    Actions,
    Button,
    Card,
    Empty,
    Field,
    Form,
    FormsModule,
    Outside,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-outside [heading]="heading()">
      <ui-card>
        @if (link.hasValue()) {
          @let l = link.value()!;
          <p>{{ 'auth.accessFor' | transloco: { email: l.email } }}</p>
          <form [uiForm]="form" (submitted)="submit()">
            <ui-field [label]="'auth.newPassword' | transloco" [hint]="'auth.passwordHint' | transloco">
              <input
                uiInput
                type="password"
                name="password"
                autocomplete="new-password"
                required
                minlength="12"
                [(ngModel)]="password"
              />
            </ui-field>
            @if (l.twoFactor) {
              <ui-field [label]="'auth.code' | transloco" [hint]="'auth.codeHint' | transloco">
                <input
                  uiInput
                  name="code"
                  autocomplete="one-time-code"
                  required
                  maxlength="20"
                  [(ngModel)]="code"
                />
              </ui-field>
            }
            <ui-actions class="wide"
              ><button uiButton [busy]="form.busy()">
                {{ 'auth.saveAndEnter' | transloco }}
              </button></ui-actions
            >
          </form>
          @if (l.hasPassword) {
            <p class="meta">{{ 'auth.accessEndsOthers' | transloco }}</p>
          }
        } @else if (link.error()) {
          <ui-empty
            scene="inviteExpired"
            [heading]="'auth.linkExpired' | transloco"
            [text]="'auth.accessExpiredText' | transloco"
          />
          <a class="meta" href="/sign-in">{{ 'app.signIn' | transloco }}</a>
        } @else {
          <ui-skeleton [lines]="4" />
        }
      </ui-card>
    </app-outside>
  `,
  styles: `
    p {
      overflow-wrap: anywhere;
    }
    a.meta {
      text-align: center;
    }
  `,
})
export class AccessPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly token = input.required<string>();
  protected readonly form = new Submit();
  protected readonly link = get<{ email: string; twoFactor: boolean; hasPassword: boolean }>(() => ({
    url: `auth/access/${encodeURIComponent(this.token())}`,
  }));
  protected readonly heading = computed(() =>
    this.link.hasValue() && !this.link.value()!.hasPassword
      ? tr('auth.setPassword')
      : tr('auth.setNewPassword'),
  );
  protected readonly password = signal('');
  protected readonly code = signal('');

  protected async submit() {
    const first = !this.link.value()!.hasPassword;
    const data = { token: this.token(), password: this.password(), code: this.code() || undefined };
    if (await this.form.run(() => this.auth.setPassword(data)))
      await this.router.navigateByUrl(first ? '/start' : '/');
  }
}
