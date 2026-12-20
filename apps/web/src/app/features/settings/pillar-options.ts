import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ADDONS, type Feature, Features } from '../../core/features';
import { REMINDER_KINDS } from '../../core/reminders';
import { attempt, type Note } from '../../core/submit';
import { Card, Check, Notice } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { ReminderOptions } from './reminder-options';

/** Reminders of one pillar and the add-ons that belong to it, switched as they change. */
@Component({
  selector: 'app-pillar-options',
  imports: [TranslocoPipe, Card, Check, Notice, ReminderOptions],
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
    @if (kinds().length) {
      <ui-card
        [heading]="'settings.notifications' | transloco"
        [lead]="'settings.notificationsLead' | transloco"
      >
        <app-reminder-options [kinds]="kinds()" />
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
  readonly pillar = input.required<Feature>();
  protected readonly addons = computed(() => ADDONS.filter((a) => a.pillar === this.pillar().id));
  protected readonly kinds = computed(() =>
    REMINDER_KINDS.filter((k) => k.feature === this.pillar().id).map((k) => k.id),
  );
  protected readonly message = signal<Note | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);

  protected async toggle(f: Feature, on: boolean) {
    const text = `${f.label}: ${on ? tr('settings.onInline') : tr('settings.offInline')}.`;
    if (!(await attempt(this.message, () => this.features.set({ [f.id]: on }), text)))
      this.epoch.update((n) => n + 1);
  }
}
