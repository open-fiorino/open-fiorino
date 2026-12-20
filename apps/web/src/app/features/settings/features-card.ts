import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { attempt, type Note } from '../../core/submit';
import { ADDONS, type Feature, type FeatureId, Features, PILLARS } from '../../core/features';
import { Button, Card, Check, Icon, Notice } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** The accent and the settings of each pillar. */
const PILLAR: Partial<Record<FeatureId, { accent: string; settings: string; of: string }>> = {
  saving: { accent: 'saving', settings: '/settings/savings', of: tr('settings.ofSaving') },
  investing: { accent: 'investing', settings: '/settings/investing', of: tr('settings.ofInvesting') },
  loans: { accent: 'debts', settings: '/settings/debts', of: tr('settings.ofDebts') },
};

/** Switches the pillars and all add-ons; an add-on of one pillar shows while the pillar is on. */
@Component({
  selector: 'app-features-card',
  imports: [TranslocoPipe, Button, Card, Check, Icon, Notice, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'settings.pillarsAndAddons' | transloco"
      [lead]="'settings.pillarsLead' | transloco"
      id="filary"
    >
      @if (features.layout(); as l) {
        @for (group of groups(); track group.heading) {
          <section>
            <h3>{{ group.heading }}</h3>
            @for (f of group.items; track f.id + epoch()) {
              <div
                class="feature"
                [attr.data-pillar]="pillar[f.id]?.accent"
                [attr.data-testid]="'feature-' + f.id"
              >
                <span class="mark" [class.off]="!l.features[f.id].on"
                  ><ui-icon [name]="f.icon" [size]="20"
                /></span>
                <div class="body">
                  <ui-check
                    [label]="f.label"
                    [hint]="f.text"
                    [checked]="l.features[f.id].on"
                    [disabled]="f.kind === 'pillar' && lastPillar() === f.id"
                    (checkedChange)="toggle(f, $event)"
                  />
                </div>
                @if (pillar[f.id]; as p) {
                  @if (l.features[f.id].on) {
                    <a
                      uiButton="secondary"
                      [small]="true"
                      [routerLink]="p.settings"
                      [attr.aria-label]="'settings.settingsOf' | transloco: { of: p.of }"
                      ><ui-icon name="gear" />{{ 'common.settings' | transloco }}</a
                    >
                  }
                }
              </div>
            }
          </section>
        }
        @if (lastPillar()) {
          <p class="meta">{{ 'settings.onePillarStays' | transloco }}</p>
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
    section + section {
      margin-top: 8px;
    }
    h3 {
      font-size: var(--type-base);
    }
    .feature {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 6px 0;
      border-bottom: 1px solid var(--line);
    }
    .feature:last-child {
      border-bottom: 0;
    }
    .mark {
      display: inline-flex;
      flex: none;
      padding: 8px;
      border-radius: var(--radius-s);
      background: var(--accent-soft);
      color: var(--accent);
    }
    .mark.off {
      background: var(--sunk);
      color: var(--text-2);
    }
    .body {
      flex: 1;
      min-width: 0;
    }
    @media (max-width: 760px) {
      .mark {
        display: none;
      }
    }
  `,
})
export class FeaturesCard {
  protected readonly features = inject(Features);
  protected readonly pillar = PILLAR;
  protected readonly groups = computed(() => [
    { heading: tr('settings.pillars'), items: PILLARS },
    {
      heading: tr('settings.addons'),
      items: ADDONS.filter((a) => !a.pillar || this.features.on(a.pillar)),
    },
  ]);
  protected readonly message = signal<Note | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);
  protected readonly lastPillar = computed(() => {
    const on = PILLARS.filter((p) => this.features.layout()?.features[p.id].on);
    return on.length === 1 ? on[0]!.id : null;
  });

  protected async toggle(f: Feature, on: boolean) {
    const text = on
      ? tr('settings.featureOn', { label: f.label })
      : tr('settings.featureOff', { label: f.label });
    if (!(await attempt(this.message, () => this.features.set({ [f.id]: on }), text)))
      this.epoch.update((n) => n + 1);
  }
}
