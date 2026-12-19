import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText } from '../../core/api';
import { ADDONS, type Feature, type FeatureId, Features, PILLARS } from '../../core/features';
import { REMINDER_KINDS, type ReminderKind, Reminders } from '../../core/reminders';
import { Card, Check, Icon, Notice } from '../../ui';

/** Where the rest of a feature's settings lives. */
const MORE: Partial<Record<FeatureId, { label: string; link: string; fragment?: string }[]>> = {
  saving: [
    { label: 'Metody oszczędzania', link: '/oszczedzanie' },
    { label: 'Kategorie i reguły', link: '/ustawienia', fragment: 'kategorie' },
  ],
  investing: [{ label: 'Rachunki maklerskie', link: '/ustawienia', fragment: 'rachunki' }],
  loans: [{ label: 'Kredyty i ich warunki', link: '/kredyty' }],
  tax: [{ label: 'Limity i stawki', link: '/podatki' }],
  business: [{ label: 'Podatek, ZUS i VAT firm', link: '/firmy' }],
  chat: [{ label: 'Agent AI (MCP)', link: '/ustawienia', fragment: 'agent' }],
};
const ACCENT: Partial<Record<FeatureId, string>> = {
  saving: 'saving',
  investing: 'investing',
  loans: 'debts',
};

/** Pillars and add-ons of the signed-in person with the options of each one that is on. */
@Component({
  selector: 'app-features-card',
  imports: [Card, Check, Icon, Notice, RouterLink],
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
              <div class="feature" [attr.data-pillar]="accent[f.id]" [attr.data-testid]="'feature-' + f.id">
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
                  @if (l.features[f.id].on) {
                    @if (kinds[f.id]; as list) {
                      @if (reminders.state(); as s) {
                        <div class="sub" role="group" [attr.aria-label]="f.label + ': przypominaj, gdy'">
                          <strong>Przypominaj, gdy:</strong>
                          @for (k of list; track k.id) {
                            <ui-check
                              [label]="k.label"
                              [hint]="k.text"
                              [checked]="!s.off.includes(k.id)"
                              (checkedChange)="remind(k.id, k.label, $event)"
                            />
                          }
                        </div>
                      }
                    }
                    @if (more[f.id]; as links) {
                      <p class="links">
                        @for (m of links; track m.label) {
                          <a [routerLink]="m.link" [fragment]="m.fragment">{{ m.label }}</a>
                        }
                      </p>
                    }
                  }
                </div>
              </div>
            }
          </section>
        }
        @if (lastPillar()) {
          <p class="meta">Jeden filar zostaje zawsze włączony.</p>
        }
        <p class="meta">
          Przypomnienia pokazują się w „Do zrobienia” na Pulpicie i przy nazwie działu w menu. Bilans nie
          wysyła maili ani powiadomień na telefon.
        </p>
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
      font-size: 1rem;
    }
    .feature {
      display: flex;
      gap: 14px;
      padding: 10px 0;
      border-bottom: 1px solid var(--line);
    }
    .feature:last-child {
      border-bottom: 0;
    }
    .mark {
      display: inline-flex;
      flex: none;
      align-self: flex-start;
      margin-top: 6px;
      padding: 8px;
      border-radius: 10px;
      background: var(--accent-grad);
      color: #fff;
    }
    .mark.off {
      background: var(--sunk);
      color: var(--text-2);
    }
    .body {
      flex: 1;
      min-width: 0;
    }
    .sub {
      display: flex;
      flex-direction: column;
      margin: 2px 0 8px;
      padding: 12px 16px 4px;
      border-radius: 12px;
      background: var(--bg);
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 18px;
      margin: 0 0 8px;
      font-size: 0.9375rem;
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
  protected readonly reminders = inject(Reminders);
  protected readonly more = MORE;
  protected readonly accent = ACCENT;
  protected readonly groups = [
    { heading: 'Filary', items: PILLARS },
    { heading: 'Dodatki', items: ADDONS },
  ];
  protected readonly kinds: Partial<Record<FeatureId, typeof REMINDER_KINDS>> = Object.fromEntries(
    PILLARS.map((p) => [p.id, REMINDER_KINDS.filter((k) => k.feature === p.id)]),
  );
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);
  protected readonly lastPillar = computed(() => {
    const on = PILLARS.filter((p) => this.features.layout()?.features[p.id].on);
    return on.length === 1 ? on[0]!.id : null;
  });

  protected toggle(f: Feature, on: boolean) {
    return this.change(
      () => this.features.set({ [f.id]: on }),
      on ? `${f.label}: włączone.` : `${f.label}: wyłączone. Dane zostają, wrócą po włączeniu.`,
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
