import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Auth } from '../../core/auth';
import { PageHeader } from '../../ui';
import { AccountsCard } from './accounts-card';
import { AgentAccess } from './agent-access';
import { CategoriesCard } from './categories-card';
import { DataCard } from './data-card';
import { EmailCard } from './email-card';
import { FeaturesCard } from './features-card';
import { HelpCard } from './help-card';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { RemindersCard } from './reminders-card';
import { SessionsCard } from './sessions-card';
import { TwoFactorCard } from './two-factor-card';

@Component({
  selector: 'app-settings-page',
  imports: [
    PageHeader,
    AgentAccess,
    AccountsCard,
    CategoriesCard,
    DataCard,
    FeaturesCard,
    PasswordCard,
    ProfileCard,
    EmailCard,
    TwoFactorCard,
    SessionsCard,
    RemindersCard,
    HelpCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header heading="Ustawienia" />
      <app-profile-card />
      <app-features-card />
      <app-reminders-card />
      <app-email-card />
      <app-password-card />
      <app-two-factor-card />
      <app-sessions-card />
      @if (canWrite()) {
        <app-categories-card />
        <app-accounts-card />
      }
      <app-agent-access />
      <app-data-card />
      <app-help-card />
    </div>
  `,
})
export class SettingsPage {
  protected readonly canWrite = inject(Auth).canWrite;
}
