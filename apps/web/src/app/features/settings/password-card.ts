import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, UiInput } from '../../ui';

@Component({
  selector: 'app-password-card',
  imports: [Actions, Button, Card, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Hasło" lead="Po zmianie inne urządzenia zostaną wylogowane, to zostaje zalogowane.">
      <form [uiForm]="form" (submitted)="change()">
        <div class="form-grid">
          <ui-field label="Obecne hasło"
            ><input
              uiInput
              type="password"
              name="current"
              autocomplete="current-password"
              required
              [(ngModel)]="current"
          /></ui-field>
          <ui-field label="Nowe hasło" hint="Co najmniej 8 znaków"
            ><input
              uiInput
              type="password"
              name="password"
              autocomplete="new-password"
              minlength="8"
              required
              [(ngModel)]="password"
          /></ui-field>
        </div>
        <ui-actions><button uiButton="secondary" [busy]="form.busy()">Zmień hasło</button></ui-actions>
      </form>
    </ui-card>
  `,
})
export class PasswordCard {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly current = signal('');
  protected readonly password = signal('');

  protected async change() {
    const body = { current: this.current(), password: this.password() };
    if (!(await this.form.run(() => this.api.post('auth/password', body)))) return;
    this.current.set('');
    this.password.set('');
    this.form.success.set('Hasło zmienione. Inne urządzenia zostały wylogowane.');
  }
}
