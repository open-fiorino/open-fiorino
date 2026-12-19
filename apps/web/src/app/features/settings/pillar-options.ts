import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ADDONS, type Feature, Features } from '../../core/features';
import { REMINDER_KINDS, type ReminderKind, Reminders } from '../../core/reminders';
import { attempt, type Note } from '../../core/submit';
import { Card, Check, Notice } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Reminders of one pillar and the add-ons that belong to it, switched as they change. */
@Component({
  selector: 'app-pillar-options',
  imports: [TranslocoPipe, Card, Check, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message(); as m) {
      <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
    }
    @if (addons().length && features.layout(); as l) {
      <ui-card [heading]="'settings.addons' | transloco" [lead]="'settings.addonsLead' | transloco">
        <div>
          @for (f of addons(); track f.id + epoch()) {
            <ui-check
              [label]="f.label"
              [hint]="f.text"
              [checked]="l.features[f.id].on"
              (checkedChange)="toggle(f, $event)"
            />
          }
        </div>
      </ui-card>
    }
    @if (reminders.state(); as s) {
      <ui-card
        [heading]="'settings.notifications' | transloco"
        [lead]="'settings.notificationsLead' | transloco"
      >
        <div role="group" [attr.aria-label]="'settings.remindWhen' | transloco">
          <strong>{{ 'settings.remindWhenLabel' | transloco }}</strong>
          @for (k of kinds(); track k.id + epoch()) {
            <ui-check
              [label]="k.label"
              [hint]="k.text"
              [checked]="!s.off.includes(k.id)"
              (checkedChange)="remind(k.id, k.label, $event)"
            />
          }
        </div>
      </ui-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class PillarOptions {
  protected readonly features = inject(Features);
  protected readonly reminders = inject(Reminders);
  readonly pillar = input.required<Feature>();
  protected readonly addons = computed(() => ADDONS.filter((a) => a.pillar === this.pillar().id));
  protected readonly kinds = computed(() => REMINDER_KINDS.filter((k) => k.feature === this.pillar().id));
  protected readonly message = signal<Note | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);

  constructor() {
    void this.reminders.load();
  }

  protected toggle(f: Feature, on: boolean) {
    return this.change(
      () => this.features.set({ [f.id]: on }),
      `${f.label}: ${on ? tr('settings.onInline') : tr('settings.offInline')}.`,
    );
  }

  protected remind(kind: ReminderKind, label: string, on: boolean) {
    return this.change(
      () => this.reminders.turn(kind, on),
      tr('settings.remindToggled', {
        word: on ? tr('settings.willRemind') : tr('settings.willNotRemind'),
        label,
      }),
    );
  }

  private async change(run: () => Promise<void>, text: string) {
    if (!(await attempt(this.message, run, text))) this.epoch.update((n) => n + 1);
  }
}
