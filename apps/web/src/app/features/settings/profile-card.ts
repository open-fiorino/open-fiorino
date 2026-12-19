import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { attempt, type Note } from '../../core/submit';
import { Auth, type User } from '../../core/auth';
import { Card, Field, Notice, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Name and household, saved as they change. */
@Component({
  selector: 'app-profile-card',
  imports: [TranslocoPipe, Card, Field, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'settings.nameAndHousehold' | transloco" [lead]="'settings.savedAtOnce' | transloco">
      @if (auth.user(); as u) {
        <div class="form-grid">
          <ui-field [label]="'settings.firstName' | transloco"
            ><input
              uiInput
              autocomplete="given-name"
              maxlength="60"
              [ngModel]="u.name"
              #name
              (change)="save('name', name.value)"
          /></ui-field>
          <ui-field [label]="'settings.householdName' | transloco"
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
  protected readonly message = signal<Note | null>(null);

  protected async save(key: 'name' | 'household', value: string) {
    await attempt(
      this.message,
      async () => this.auth.user.set(await this.api.patch<User>('auth/me', { [key]: value })),
      tr('common.changesSaved'),
    );
  }
}
