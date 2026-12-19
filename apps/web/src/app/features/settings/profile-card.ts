import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Auth, type User } from '../../core/auth';
import { Card, Field, Notice, UiInput } from '../../ui';

/** Name and household, saved as they change. */
@Component({
  selector: 'app-profile-card',
  imports: [Card, Field, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Twoje konto" lead="Zmiany zapisują się od razu.">
      @if (auth.user(); as u) {
        <div class="form-grid">
          <ui-field label="Imię"
            ><input
              uiInput
              autocomplete="given-name"
              maxlength="60"
              [ngModel]="u.name"
              #name
              (change)="save('name', name.value)"
          /></ui-field>
          <ui-field label="Nazwa domu"
            ><input
              uiInput
              maxlength="60"
              [readonly]="u.role !== 'owner'"
              [ngModel]="u.household"
              #household
              (change)="save('household', household.value)"
          /></ui-field>
        </div>
      }
      @if (message(); as m) {
        <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
      }
    </ui-card>
  `,
})
export class ProfileCard {
  protected readonly auth = inject(Auth);
  private readonly api = inject(Api);
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);

  protected async save(key: 'name' | 'household', value: string) {
    try {
      this.auth.user.set(await this.api.patch<User>('auth/me', { [key]: value }));
      this.message.set({ kind: 'success', text: 'Zapisane.' });
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }
}
