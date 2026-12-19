import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { errorText } from '../../core/api';
import { ADDONS, type Feature, Features, PILLARS } from '../../core/features';
import { Card, Check, Notice } from '../../ui';

/** Pillars and add-ons of the signed-in person, switched on and off as they change. */
@Component({
  selector: 'app-features-card',
  imports: [Card, Check, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Filary i dodatki"
      lead="Wyłączone znikają z menu i z Pulpitu. Dane zostają, wrócą po włączeniu."
      id="filary"
    >
      @if (features.layout(); as l) {
        @for (group of groups; track group.heading) {
          <section>
            <h3>{{ group.heading }}</h3>
            @for (f of group.items; track f.id + epoch()) {
              <ui-check
                [label]="f.label"
                [hint]="f.text"
                [checked]="l.features[f.id].on"
                [disabled]="f.kind === 'pillar' && lastPillar() === f.id"
                (checkedChange)="toggle(f, $event)"
              />
            }
          </section>
        }
        @if (lastPillar()) {
          <p class="meta">Jeden filar zostaje zawsze włączony.</p>
        }
      }
      @if (message(); as m) {
        <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
      }
    </ui-card>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
    }
    h3 {
      margin: 0;
      font-size: 1rem;
    }
    section + section {
      margin-top: 8px;
    }
  `,
})
export class FeaturesCard {
  protected readonly features = inject(Features);
  protected readonly groups = [
    { heading: 'Filary', items: PILLARS },
    { heading: 'Dodatki', items: ADDONS },
  ];
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);
  protected readonly lastPillar = computed(() => {
    const on = PILLARS.filter((p) => this.features.layout()?.features[p.id].on);
    return on.length === 1 ? on[0]!.id : null;
  });

  protected async toggle(f: Feature, on: boolean) {
    try {
      await this.features.set({ [f.id]: on });
      this.message.set({
        kind: 'success',
        text: on ? `${f.label}: włączone.` : `${f.label}: wyłączone. Dane zostają, wrócą po włączeniu.`,
      });
    } catch (e) {
      this.epoch.update((n) => n + 1);
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }
}
