import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Failure } from '../../core/failure';
import { Reminders } from '../../core/reminders';
import { attempt, type Note, Submit } from '../../core/submit';
import { Actions, Button, Card, DayPipe, Field, Form, Icon, Notice, UiInput, Empty } from '../../ui';
import { today } from '../../core/today';
import { CalendarButton } from '../../shell/calendar-button';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** The person's own reminders; those made from data are options of the pillars. */
@Component({
  selector: 'app-reminders-card',
  imports: [
    Empty,
    Failure,
    CalendarButton,
    TranslocoPipe,
    Actions,
    Button,
    Card,
    DayPipe,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'settings.ownReminders' | transloco" id="przypomnienia">
      @if (reminders.state(); as s) {
        <section>
          <form [uiForm]="form" (submitted)="add()">
            <div class="form-grid">
              <ui-field [label]="'settings.remindAbout' | transloco"
                ><input uiInput name="title" maxlength="120" required [(ngModel)]="title"
              /></ui-field>
              <ui-field [label]="'common.day' | transloco"
                ><input uiInput type="date" name="day" required [(ngModel)]="day"
              /></ui-field>
            </div>
            <ui-actions
              ><button uiButton="secondary" [busy]="form.busy()">
                {{ 'settings.addReminder' | transloco }}
              </button></ui-actions
            >
          </form>
          @if (s.own.length) {
            <ul class="own rows" data-testid="own-reminders">
              @for (r of s.own; track r.id) {
                <li>
                  <span class="grow"
                    ><strong>{{ r.title }}</strong
                    ><span class="meta num">{{ r.day | day }}</span></span
                  >
                  <app-calendar-button
                    [uid]="'reminder-' + r.id"
                    [title]="r.title"
                    [day]="r.day"
                    [lead]="0"
                  />
                  <button
                    uiButton="icon"
                    type="button"
                    [attr.aria-label]="'settings.removeReminderOf' | transloco: { title: r.title }"
                    [title]="'settings.removeReminder' | transloco"
                    (click)="remove(r.id)"
                  >
                    <ui-icon name="trash" />
                  </button>
                </li>
              }
            </ul>
          } @else {
            <ui-empty small scene="quiet" [heading]="'settings.noReminders' | transloco" />
          }
          @if (message(); as m) {
            <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
          }
        </section>
      } @else if (reminders.error()) {
        <app-failure small [of]="reminders" />
      }
    </ui-card>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    section + section {
      margin-top: 16px;
    }
    h3 {
      margin: 0;
      font-size: var(--type-base);
    }
    p {
      margin: 0;
    }
    .own {
      display: flex;
      flex-direction: column;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    .own li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 0;
      border-top: 1px solid var(--line);
    }
    .grow {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class RemindersCard {
  protected readonly reminders = inject(Reminders);
  protected readonly form = new Submit();
  protected readonly title = signal('');
  protected readonly day = signal(today(1));
  protected readonly message = signal<Note | null>(null);

  constructor() {
    void this.reminders.load(true);
  }

  protected async add() {
    const body = { title: this.title(), day: this.day() };
    if (!(await this.form.run(() => this.reminders.create(body)))) return;
    this.title.set('');
    this.form.success.set(tr('settings.reminderAdded'));
  }

  protected async remove(id: number) {
    await attempt(this.message, () => this.reminders.remove(id));
  }
}
