import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth, type User } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

@Component({
  selector: 'app-email-card',
  imports: [TranslocoPipe, Actions, Button, Card, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'common.email' | transloco"
      [lead]="'settings.signInAs' | transloco: { email: auth.user()?.email ?? '' }"
    >
      <form [uiForm]="form" (submitted)="change()">
        <div class="form-grid">
          <ui-field [label]="'settings.newEmail' | transloco"
            ><input
              uiInput
              type="email"
              name="email"
              autocomplete="email"
              maxlength="200"
              required
              [(ngModel)]="email"
          /></ui-field>
          <ui-field [label]="'common.password' | transloco" [hint]="'settings.provesItsYou' | transloco"
            ><input
              uiInput
              type="password"
              name="password"
              autocomplete="current-password"
              required
              [(ngModel)]="password"
          /></ui-field>
        </div>
        <ui-actions
          ><button uiButton="secondary" [busy]="form.busy()">
            {{ 'settings.changeEmail' | transloco }}
          </button></ui-actions
        >
      </form>
    </ui-card>
  `,
})
export class EmailCard {
  protected readonly auth = inject(Auth);
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly email = signal('');
  protected readonly password = signal('');

  protected async change() {
    const body = { email: this.email().trim(), password: this.password() };
    let user: User | undefined;
    if (!(await this.form.run(async () => (user = await this.api.post<User>('auth/email', body))))) return;
    this.auth.user.set(user!);
    this.email.set('');
    this.password.set('');
    this.form.success.set(tr('settings.emailSaved', { email: user!.email }));
  }
}
