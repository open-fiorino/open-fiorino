import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { attempt, type Note } from '../../core/submit';
import { Auth, type User } from '../../core/auth';
import { Card, Field, Notice, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { LANGUAGE_CHOICES, type LanguageChoice, otherLanguage, tr } from '../../core/i18n';

/** Set just before the page loads again in the new language, so the card can say the choice was saved. */
const SAVED = 'languageSaved';
const NAMES: Record<LanguageChoice, string> = {
  auto: 'settings.languageAuto',
  pl: 'settings.languagePl',
  en: 'settings.languageEn',
};

/** Name, household and language, saved as they change. A new language loads the same page again. */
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
          <ui-field [label]="'settings.language' | transloco"
            ><select uiInput name="language" [ngModel]="language()" (ngModelChange)="choose($event)">
              @for (c of choices; track c) {
                <option [ngValue]="c" [attr.lang]="c === 'auto' ? null : c">
                  {{ names[c] | transloco }}
                </option>
              }
            </select></ui-field
          >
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
  protected readonly message = signal<Note | null>(
    sessionStorage.getItem(SAVED) ? { kind: 'success', text: tr('settings.languageSaved') } : null,
  );
  protected readonly choices = LANGUAGE_CHOICES;
  protected readonly names = NAMES;
  protected readonly language = linkedSignal(() => this.auth.user()?.language ?? 'auto');

  constructor() {
    sessionStorage.removeItem(SAVED);
  }

  protected async choose(language: LanguageChoice) {
    const before = this.language();
    this.language.set(language);
    const saved = await attempt(this.message, async () =>
      this.auth.user.set(await this.api.patch<User>('auth/me', { language })),
    );
    if (!saved) {
      this.language.set(before);
      return;
    }
    if (!otherLanguage(language)) {
      this.message.set({ kind: 'success', text: tr('settings.languageSaved') });
      return;
    }
    sessionStorage.setItem(SAVED, '1');
    location.reload();
  }

  protected async save(key: 'name' | 'household', value: string) {
    await attempt(
      this.message,
      async () => this.auth.user.set(await this.api.patch<User>('auth/me', { [key]: value })),
      tr('common.changesSaved'),
    );
  }
}
