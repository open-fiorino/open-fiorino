import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { addToCalendar } from '../core/calendar';
import { Button, Icon } from '../ui';
import { TranslocoPipe } from '@jsverse/transloco';

/** A small calendar beside a date: hands it over to the calendar of the device, with a reminder ahead. */
@Component({
  selector: 'app-calendar-button',
  imports: [TranslocoPipe, Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button
    uiButton="icon"
    type="button"
    [attr.aria-label]="'shell.addToCalendarNamed' | transloco: { title: title() }"
    [title]="'shell.addToCalendar' | transloco"
    (click)="add()"
  >
    <ui-icon name="calendar" [size]="18" />
  </button>`,
})
export class CalendarButton {
  /** Stays the same for the same date, so a calendar that has it updates it. */
  readonly uid = input.required<string>();
  /** Goes to an outside calendar: no amounts and no account numbers. */
  readonly title = input.required<string>();
  readonly day = input.required<string>();
  readonly lead = input(3);

  protected add() {
    addToCalendar({ uid: this.uid(), title: this.title(), day: this.day(), lead: this.lead() });
  }
}
