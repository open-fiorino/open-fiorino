import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeader } from '../../ui';
import { AgentAccess } from './agent-access';
import { FeaturesCard } from './features-card';
import { HelpCard } from './help-card';
import { RemindersCard } from './reminders-card';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-settings-page',
  imports: [TranslocoPipe, PageHeader, AgentAccess, FeaturesCard, RemindersCard, HelpCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="'common.settings' | transloco" />
      <app-features-card />
      <app-reminders-card />
      <app-agent-access />
      <app-help-card />
    </div>
  `,
})
export class SettingsPage {}
