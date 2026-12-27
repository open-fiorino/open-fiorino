import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ReminderKind } from '../../core/reminders';
import { Dialog } from '../../ui';
import { ReminderOptions } from './reminder-options';

/** What a screen lets set once in a while, opened from its header: reminders and switches, never a form. */
@Component({
  selector: 'app-screen-settings',
  imports: [TranslocoPipe, Dialog, ReminderOptions],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'settings.ofScreen' | transloco: { screen: screen() }" [(open)]="open">
      @if (reminders().length) {
        <app-reminder-options [kinds]="reminders()" />
      }
      <ng-content />
    </ui-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class ScreenSettings {
  readonly screen = input.required<string>();
  readonly reminders = input<ReminderKind[]>([]);
  readonly open = signal(false);
}
