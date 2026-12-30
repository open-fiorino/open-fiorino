import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Auth, type User } from '../../core/auth';
import { type FeatureId, Features, PILLARS } from '../../core/features';
import {
  Actions,
  Button,
  Card,
  Check,
  Field,
  Form,
  Icon,
  Scene,
  type SceneName,
  UiInput,
  Logo,
} from '../../ui';
import { type Brought, SourceImport } from '../import/source-import';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * First run after sign-up: the household's name, the pillars to use, then the first file of the first pillar.
 * Every step can be skipped; without a choice all three pillars stay on and the home has no budget.
 */
@Component({
  selector: 'app-start-page',
  imports: [
    Logo,
    TranslocoPipe,
    Actions,
    Button,
    Card,
    Check,
    Field,
    Form,
    FormsModule,
    Scene,
    Icon,
    RouterLink,
    SourceImport,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header>
        <ui-logo [height]="48" />
        <a uiButton="link" routerLink="/">{{ 'start.finishLater' | transloco }}</a>
      </header>
      @if (canImport()) {
        <ol class="steps" [attr.aria-label]="'start.steps' | transloco">
          <li [class.on]="step() === 1" [attr.aria-current]="step() === 1 ? 'step' : null">
            {{ 'start.stepHousehold' | transloco }}
          </li>
          <li [class.on]="step() === 2" [attr.aria-current]="step() === 2 ? 'step' : null">
            {{ 'start.stepImport' | transloco }}
          </li>
        </ol>
      }

      @if (step() === 1) {
        <form [uiForm]="form" (submitted)="next()">
          <ui-card>
            @if (auth.user(); as u) {
              <p class="meta">{{ 'start.accountCreated' | transloco: { email: u.email } }}</p>
            }
            @if (owner()) {
              <ui-scene name="stepPeople" [size]="96" />
              <h1>{{ 'start.householdQuestion' | transloco }}</h1>
              <ui-field [label]="'start.householdName' | transloco">
                <input uiInput name="household" maxlength="60" [(ngModel)]="household" />
              </ui-field>
            } @else {
              <h1>{{ 'start.yourHousehold' | transloco: { household: auth.user()?.household } }}</h1>
            }
          </ui-card>
          <ui-card [heading]="'start.pillarsQuestion' | transloco" [lead]="'start.pillarsText' | transloco">
            <div class="sources" role="group" [attr.aria-label]="'start.pillars' | transloco">
              @for (p of pillars; track p.id) {
                <div class="pillar">
                  <button
                    type="button"
                    [attr.data-pillar]="art[p.id]"
                    [attr.aria-pressed]="chosen().includes(p.id)"
                    (click)="pick(p.id)"
                  >
                    <span class="top"
                      ><ui-scene [name]="scenes[art[p.id]!]" [size]="112" />
                      <span class="tick" aria-hidden="true">
                        @if (chosen().includes(p.id)) {
                          <ui-icon name="check" [size]="18" />
                        }
                      </span>
                    </span>
                    <strong>{{ p.label }}</strong>
                    <span class="meta">{{ p.text }}</span>
                  </button>
                  @if (p.id === 'saving' && chosen().includes('saving') && newHome()) {
                    <ui-check
                      [label]="'start.envelopes' | transloco"
                      [hint]="'start.envelopesHint' | transloco"
                      [(checked)]="envelopes"
                    />
                  }
                </div>
              }
            </div>
          </ui-card>
          <ui-actions
            ><button uiButton [busy]="form.busy()">{{ 'start.next' | transloco }}</button>
            <a uiButton="secondary" routerLink="/">{{ 'start.skip' | transloco }}</a>
          </ui-actions>
        </form>
      } @else {
        <div class="stack">
          <ui-scene name="stepSource" [size]="96" />
          <app-source-import [links]="false" (imported)="go(seen[$event])" />
          <ui-actions>
            <button uiButton="secondary" type="button" (click)="step.set(1)">
              <ui-icon name="left" />{{ 'start.back' | transloco }}
            </button>
            <a uiButton="secondary" routerLink="/">{{ 'start.skip' | transloco }}</a>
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
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    h1 {
      margin: 0;
      font-size: var(--type-xl);
    }
    .steps {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .steps li {
      padding-top: 10px;
      border-top: 5px solid var(--line);
    }
    .steps li.on {
      border-top-color: var(--accent);
      color: var(--text);
      font-weight: 500;
    }
    .sources {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 12px;
    }
    .pillar {
      display: grid;
    }
    .sources:has(ui-check) .pillar {
      grid-row: span 2;
      grid-template-rows: subgrid;
      row-gap: 4px;
    }
    .sources button {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      padding: 16px;
      border: 2px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .sources button[aria-pressed='true'] {
      border-color: var(--accent);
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
      border-radius: var(--radius-xs);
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
  protected readonly canImport = this.auth.canImport;
  /** Only an administrator renames the household. */
  protected readonly owner = computed(() => this.auth.user()?.role === 'owner');
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly features = inject(Features);
  protected readonly pillars = PILLARS;
  protected readonly scenes: Record<'saving' | 'investing' | 'debts', SceneName> = {
    saving: 'jars',
    investing: 'investments',
    debts: 'loans',
  };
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
  /** Where the first file shows. */
  protected readonly seen: Record<Brought, string> = {
    broker: '/investments',
    bank: '/transactions',
    loan: '/loans',
  };
  protected readonly form = new Submit();
  private readonly members = get<{ people: unknown[] }>(() =>
    this.owner() ? { url: 'household' } : undefined,
  );
  /** Only who just made the home picks its budget; a person who joined keeps the home's way. */
  protected readonly newHome = computed(
    () => this.members.value()?.people.length === 1 && this.features.layout()?.saving.budget === 'none',
  );
  protected readonly envelopes = signal(false);

  constructor() {
    void this.features.load();
  }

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
    if (this.envelopes() && chosen.includes('saving') && this.newHome()) {
      if (!(await this.form.run(() => this.features.setSaving({ budget: 'envelopes' })))) return;
    }
    const first = this.first();
    if (!this.canImport()) await this.go('/');
    else if (first === 'loans' && this.canWrite()) await this.go('/loans/new');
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
