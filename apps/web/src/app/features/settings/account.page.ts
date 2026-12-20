import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DataCard } from './data-card';
import { EmailCard } from './email-card';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { SessionsCard } from './sessions-card';
import { TwoFactorCard } from './two-factor-card';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

/** The signed-in person: name, e-mail, password, second step and devices. */
@Component({
  selector: 'app-account-page',
  imports: [
    Header,
    TranslocoPipe,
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
      <app-header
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
