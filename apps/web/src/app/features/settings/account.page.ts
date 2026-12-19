import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeader } from '../../ui';
import { DataCard } from './data-card';
import { EmailCard } from './email-card';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { SessionsCard } from './sessions-card';
import { TwoFactorCard } from './two-factor-card';
import { TranslocoPipe } from '@jsverse/transloco';

/** The signed-in person: name, e-mail, password, second step and devices. */
@Component({
  selector: 'app-account-page',
  imports: [
    TranslocoPipe,
    PageHeader,
    DataCard,
    ProfileCard,
    EmailCard,
    PasswordCard,
    TwoFactorCard,
    SessionsCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header
        [heading]="'settings.yourAccount' | transloco"
        [lead]="'settings.accountLead' | transloco"
      />
      <app-profile-card />
      <app-email-card />
      <app-password-card />
      <app-two-factor-card />
      <app-sessions-card />
      <app-data-card />
    </div>
  `,
})
export class AccountPage {}
