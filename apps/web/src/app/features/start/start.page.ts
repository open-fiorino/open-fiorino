import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Auth, type User } from '../../core/auth';
import { type FeatureId, Features, PILLARS } from '../../core/features';
import { Actions, Art, Button, Card, Field, Form, Icon, UiInput } from '../../ui';
import { BankImport } from '../import/bank-import';
import { BrokerImport } from '../import/broker-import';

/**
 * First run after sign-up: the household's name, the pillars to use, then the first file of the first pillar.
 * Every step can be skipped; without a choice all three pillars stay on.
 */
@Component({
  selector: 'app-start-page',
  imports: [
    Actions,
    Art,
    BankImport,
    BrokerImport,
    Button,
    Card,
    Field,
    Form,
    FormsModule,
    Icon,
    RouterLink,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header>
        <div class="brand"><img src="favicon.svg" width="32" height="32" alt="" /><span>Bilans</span></div>
        <a uiButton="link" routerLink="/">Dokończę później</a>
      </header>
      @if (canWrite()) {
        <ol class="steps" aria-label="Kroki">
          <li [class.on]="step() === 1" [attr.aria-current]="step() === 1 ? 'step' : null">
            1. Dom i filary
          </li>
          <li [class.on]="step() === 2" [attr.aria-current]="step() === 2 ? 'step' : null">
            2. Pierwszy import
          </li>
        </ol>
      }

      @if (step() === 1) {
        <form [uiForm]="form" (submitted)="next()">
          <ui-card>
            @if (auth.user(); as u) {
              <p class="meta">Konto założone: {{ u.email }}</p>
            }
            @if (owner()) {
              <h1>Jak się nazywa Wasz dom?</h1>
              <ui-field label="Nazwa domu" hint="Zmienisz w każdej chwili w Ustawieniach">
                <input uiInput name="household" maxlength="60" [(ngModel)]="household" />
              </ui-field>
            } @else {
              <h1>Wasz dom: {{ auth.user()?.household }}</h1>
            }
          </ui-card>
          <ui-card
            heading="Czym się zajmiecie?"
            lead="Wybierzcie jeden filar albo kilka. Menu pokaże tylko je; resztę włączycie w Ustawieniach."
          >
            <div class="sources" role="group" aria-label="Filary">
              @for (p of pillars; track p.id) {
                <button
                  type="button"
                  [attr.data-pillar]="art[p.id]"
                  [attr.aria-pressed]="chosen().includes(p.id)"
                  (click)="pick(p.id)"
                >
                  <span class="top"
                    ><ui-art [name]="art[p.id]!" />
                    <span class="tick" aria-hidden="true">
                      @if (chosen().includes(p.id)) {
                        <ui-icon name="check" [size]="18" />
                      }
                    </span>
                  </span>
                  <strong>{{ p.label }}</strong>
                  <span class="meta">{{ p.text }}</span>
                </button>
              }
            </div>
          </ui-card>
          <ui-actions
            ><button uiButton [busy]="form.busy()">Dalej</button>
            <a uiButton="secondary" routerLink="/">Pomiń</a>
          </ui-actions>
        </form>
      } @else {
        <div class="stack">
          @if (first() === 'investing') {
            <app-broker-import [chartLink]="false" (imported)="$event && go('/inwestycje')" />
          } @else {
            <app-bank-import (imported)="go('/transakcje')" />
          }
          <ui-actions>
            <button uiButton="secondary" type="button" (click)="step.set(1)">
              <ui-icon name="left" />Wstecz
            </button>
            <a uiButton="secondary" routerLink="/">Pomiń</a>
          </ui-actions>
        </div>
      }
    </main>
  `,
  styles: `
    main {
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: min(760px, 100%);
      min-height: 100dvh;
      margin: 0 auto;
      padding: 24px 16px 48px;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: var(--display);
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: -0.03em;
    }
    h1 {
      margin: 0;
      font-size: 1.5rem;
    }
    .steps {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
      color: var(--text-2);
      font-size: 0.875rem;
    }
    .steps li {
      padding-top: 10px;
      border-top: 5px solid var(--line);
    }
    .steps li.on {
      border-top-color: var(--accent);
      color: var(--text);
      font-weight: 700;
    }
    .sources {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 12px;
    }
    .sources button {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      padding: 16px;
      border: 2px solid var(--line);
      border-radius: 20px;
      background: linear-gradient(170deg, var(--glow), transparent 70%), var(--card);
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .sources button[aria-pressed='true'] {
      border-color: var(--accent);
    }
    .top ui-art {
      width: 128px;
    }
    .top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      align-self: stretch;
    }
    .tick {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border: 1.5px solid var(--control);
      border-radius: 7px;
    }
    [aria-pressed='true'] .tick {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--card);
    }
    .sources button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
  `,
})
export class StartPage {
  protected readonly auth = inject(Auth);
  protected readonly canWrite = this.auth.canWrite;
  /** Only the owner renames the household. */
  protected readonly owner = computed(() => this.auth.user()?.role === 'owner');
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly features = inject(Features);
  protected readonly pillars = PILLARS;
  protected readonly art: Partial<Record<FeatureId, 'saving' | 'investing' | 'debts'>> = {
    saving: 'saving',
    investing: 'investing',
    loans: 'debts',
  };
  protected readonly household = linkedSignal(() => this.auth.user()?.household ?? '');
  protected readonly chosen = signal<FeatureId[]>([]);
  /** The first chosen pillar, in the order of the list: its first import comes next. */
  protected readonly first = computed(() => PILLARS.find((p) => this.chosen().includes(p.id))?.id);
  protected readonly step = signal<1 | 2>(1);
  protected readonly form = new Submit();

  protected async next() {
    const name = this.household().trim();
    if (this.owner() && name && name !== this.auth.user()?.household) {
      const ok = await this.form.run(async () =>
        this.auth.user.set(await this.api.patch<User>('auth/me', { household: name })),
      );
      if (!ok) return;
    }
    const chosen = this.chosen();
    if (chosen.length) {
      const patch = Object.fromEntries(PILLARS.map((p) => [p.id, chosen.includes(p.id)]));
      if (!(await this.form.run(() => this.features.set(patch)))) return;
    }
    const first = this.first();
    if (!this.canWrite()) await this.go('/');
    else if (first === 'loans') await this.go('/kredyty/nowy');
    else if (first) this.step.set(2);
    else await this.go('/');
  }

  protected pick(id: FeatureId) {
    this.chosen.update((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  protected go(url: string) {
    return this.router.navigateByUrl(url);
  }
}
