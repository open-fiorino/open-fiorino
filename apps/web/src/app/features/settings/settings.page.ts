import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeader } from '../../ui';
import { AccountsCard } from './accounts-card';
import { AgentAccess } from './agent-access';

@Component({
  selector: 'app-settings-page',
  imports: [PageHeader, AgentAccess, AccountsCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header heading="Ustawienia" />
      <app-accounts-card />
      <app-agent-access />
    </div>
  `,
})
export class SettingsPage {}
