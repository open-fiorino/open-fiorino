import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeader } from '../../ui';
import { AgentAccess } from './agent-access';
import { DataCard } from './data-card';
import { EmailCard } from './email-card';
import { FeaturesCard } from './features-card';
import { HelpCard } from './help-card';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { RemindersCard } from './reminders-card';
import { SessionsCard } from './sessions-card';
import { TwoFactorCard } from './two-factor-card';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-settings-page',
  imports: [
    TranslocoPipe,
    PageHeader,
    AgentAccess,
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
      <ui-page-header [heading]="'common.settings' | transloco" />
      <app-features-card />
      <app-profile-card />
      <app-reminders-card />
      <app-email-card />
      <app-password-card />
      <app-two-factor-card />
      <app-sessions-card />
      <app-agent-access />
      <app-data-card />
      <app-help-card />
    </div>
  `,
})
export class SettingsPage {}
