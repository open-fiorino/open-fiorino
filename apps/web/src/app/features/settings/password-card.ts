import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Card, Field, Notice, UiInput } from '../../ui';

@Component({
  selector: 'app-password-card',
  imports: [Button, Card, Field, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Hasło" lead="Po zmianie inne urządzenia zostaną wylogowane, to zostaje zalogowane.">
      <form class="stack" (ngSubmit)="change()">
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
              required
              [(ngModel)]="password"
          /></ui-field>
        </div>
        @if (message(); as m) {
          <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
        }
        <div>
          <button uiButton [disabled]="busy() || !current() || !password()">Zmień hasło</button>
        </div>
      </form>
    </ui-card>
  `,
})
export class PasswordCard {
  private readonly api = inject(Api);
  protected readonly current = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);

  protected async change() {
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.api.post('auth/password', { current: this.current(), password: this.password() });
      this.current.set('');
      this.password.set('');
      this.message.set({ kind: 'success', text: 'Hasło zmienione. Inne urządzenia zostały wylogowane.' });
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    } finally {
      this.busy.set(false);
    }
  }
}
