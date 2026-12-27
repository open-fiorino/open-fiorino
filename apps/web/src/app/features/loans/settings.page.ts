import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { Card } from '../../ui';
import { AddonCheck } from '../settings/addon-check';
import { ReminderOptions } from '../settings/reminder-options';

/** What Debts lets set: the add-on for businesses and the reminders of loans. */
@Component({
  selector: 'app-debt-settings-page',
  imports: [AddonCheck, Card, Header, ReminderOptions, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'common.settings' | transloco" />
      <ui-card [heading]="'settings.addons' | transloco" data-testid="debt-addons">
        <app-addon-check of="business" />
      </ui-card>
      <ui-card [heading]="'settings.remindWhen' | transloco" data-testid="debt-reminders">
        <app-reminder-options [kinds]="['loan', 'rate']" [titled]="false" />
      </ui-card>
    </div>
  `,
})
export class DebtSettingsPage {}
