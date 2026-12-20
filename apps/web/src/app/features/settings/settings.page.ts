import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AgentAccess } from './agent-access';
import { FeaturesCard } from './features-card';
import { HelpCard } from './help-card';
import { RemindersCard } from './reminders-card';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

@Component({
  selector: 'app-settings-page',
  imports: [Header, TranslocoPipe, AgentAccess, FeaturesCard, RemindersCard, HelpCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'common.settings' | transloco" />
      <app-features-card />
      <app-reminders-card />
      <app-agent-access />
      <app-help-card />
    </div>
  `,
})
export class SettingsPage {}
