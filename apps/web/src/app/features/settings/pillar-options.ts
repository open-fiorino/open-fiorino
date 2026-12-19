import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { errorText } from '../../core/api';
import { ADDONS, type Feature, Features } from '../../core/features';
import { REMINDER_KINDS, type ReminderKind, Reminders } from '../../core/reminders';
import { Card, Check, Notice } from '../../ui';

/** Reminders of one pillar and the add-ons that belong to it, switched as they change. */
@Component({
  selector: 'app-pillar-options',
  imports: [Card, Check, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message(); as m) {
      <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
    }
    @if (addons().length && features.layout(); as l) {
      <ui-card heading="Dodatki" lead="Wyłączony znika z menu. Dane zostają, wrócą po włączeniu.">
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
        heading="Powiadomienia"
        lead="Pokazują się w „Do zrobienia” na Pulpicie i przy nazwie filaru w menu. Bilans nie wysyła maili ani powiadomień na telefon."
      >
        <div role="group" aria-label="Przypominaj, gdy">
          <strong>Przypominaj, gdy:</strong>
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
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);

  constructor() {
    void this.reminders.load();
  }

  protected toggle(f: Feature, on: boolean) {
    return this.change(
      () => this.features.set({ [f.id]: on }),
      `${f.label}: ${on ? 'włączone' : 'wyłączone. Dane zostają, wrócą po włączeniu'}.`,
    );
  }

  protected remind(kind: ReminderKind, label: string, on: boolean) {
    return this.change(
      () => this.reminders.turn(kind, on),
      `${on ? 'Przypomnimy' : 'Nie przypomnimy'}, gdy ${label}.`,
    );
  }

  private async change(run: () => Promise<void>, text: string) {
    try {
      await run();
      this.message.set({ kind: 'success', text });
    } catch (e) {
      this.epoch.update((n) => n + 1);
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }
}
