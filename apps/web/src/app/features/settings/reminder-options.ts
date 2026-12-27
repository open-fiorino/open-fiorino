import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { REMINDER_KINDS, type ReminderKind, Reminders } from '../../core/reminders';
import { attempt, type Note } from '../../core/submit';
import { Check, Notice } from '../../ui';

/** Reminders made from data, switched as they change: "Przypominaj, gdy…". Each person has their own. */
@Component({
  selector: 'app-reminder-options',
  imports: [TranslocoPipe, Check, Failure, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (reminders.state(); as s) {
      <div role="group" [attr.aria-label]="'settings.remindWhen' | transloco">
        @if (titled()) {
          <strong>{{ 'settings.remindWhenLabel' | transloco }}</strong>
        }
        @for (k of shown(); track k.id + epoch()) {
          <ui-check
            [label]="k.label"
            [hint]="k.text"
            [checked]="!s.off.includes(k.id)"
            (checkedChange)="turn(k.id, k.label, $event)"
          />
        }
      </div>
    } @else if (reminders.error()) {
      <app-failure small [of]="reminders" />
    }
    @if (message(); as m) {
      <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
    }
  `,
})
export class ReminderOptions {
  protected readonly reminders = inject(Reminders);
  readonly kinds = input.required<ReminderKind[]>();
  /** Off inside a card that already says "Przypominaj, gdy". */
  readonly titled = input(true);
  protected readonly shown = computed(() => REMINDER_KINDS.filter((k) => this.kinds().includes(k.id)));
  protected readonly message = signal<Note | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);

  constructor() {
    void this.reminders.load();
  }

  protected async turn(kind: ReminderKind, label: string, on: boolean) {
    const word = on ? tr('settings.willRemind') : tr('settings.willNotRemind');
    const text = tr('settings.remindToggled', { word, label });
    if (!(await attempt(this.message, () => this.reminders.turn(kind, on), text)))
      this.epoch.update((n) => n + 1);
  }
}
