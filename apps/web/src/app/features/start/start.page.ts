import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Auth, type User } from '../../core/auth';
import { Actions, Button, Card, Field, Form, Icon, type IconName, UiInput } from '../../ui';
import { BankImport } from '../import/bank-import';
import { XtbImport } from '../import/xtb-import';

type Source = 'xtb' | 'bank' | 'loan';

const SOURCES: { value: Source; icon: IconName; title: string; text: string }[] = [
  {
    value: 'xtb',
    icon: 'chart',
    title: 'Inwestycje z XTB',
    text: 'Historia konta z xStation. Z niej wykres zysku dzień po dniu.',
  },
  {
    value: 'bank',
    icon: 'receipt',
    title: 'Wyciąg z banku',
    text: 'CSV albo MT940. Z niego wydatki w kategoriach.',
  },
  {
    value: 'loan',
    icon: 'home',
    title: 'Kredyt',
    text: 'Dane z umowy. Z nich harmonogram spłaty i nadpłaty.',
  },
];

/** First run after sign-up: the household's name, where to start, the first file. Every step can be skipped. */
@Component({
  selector: 'app-start-page',
  imports: [
    Actions,
    BankImport,
    Button,
    Card,
    Field,
    Form,
    FormsModule,
    Icon,
    RouterLink,
    UiInput,
    XtbImport,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header>
        <div class="brand"><img src="favicon.svg" width="32" height="32" alt="" /><span>Bilans</span></div>
        <a uiButton="link" routerLink="/">Dokończę później</a>
      </header>
      <ol class="steps" aria-label="Kroki">
        <li [class.on]="step() === 1" [attr.aria-current]="step() === 1 ? 'step' : null">1. Dom</li>
        <li [class.on]="step() === 2" [attr.aria-current]="step() === 2 ? 'step' : null">
          2. Pierwszy import
        </li>
      </ol>

      @if (step() === 1) {
        <form [uiForm]="form" (submitted)="next()">
          <ui-card>
            @if (auth.user(); as u) {
              <p class="meta">Konto założone: {{ u.email }}</p>
            }
            <h1>Jak się nazywa Wasz dom?</h1>
            <ui-field label="Nazwa domu" hint="Zmienisz w każdej chwili w Ustawieniach">
              <input uiInput name="household" maxlength="60" [(ngModel)]="household" />
            </ui-field>
          </ui-card>
          <ui-card heading="Od czego zaczynacie?" lead="Resztę dodacie później z menu.">
            <div class="sources" role="radiogroup" aria-label="Od czego zaczynacie">
              @for (s of sources; track s.value) {
                <button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="source() === s.value"
                  (click)="source.set(s.value)"
                >
                  <ui-icon [name]="s.icon" [size]="22" />
                  <strong>{{ s.title }}</strong>
                  <span class="meta">{{ s.text }}</span>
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
          @if (source() === 'xtb') {
            <app-xtb-import [chartLink]="false" (imported)="$event && go('/inwestycje')" />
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
      font-size: 1.5rem;
      font-weight: 700;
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
      border-top: 6px solid var(--line);
    }
    .steps li.on {
      border-top-color: var(--text);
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
      border-radius: 12px;
      background: var(--card);
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .sources button[aria-checked='true'] {
      border-color: var(--text);
    }
    .sources button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
  `,
})
export class StartPage {
  protected readonly auth = inject(Auth);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly sources = SOURCES;
  protected readonly household = linkedSignal(() => this.auth.user()?.household ?? '');
  protected readonly source = signal<Source | null>(null);
  protected readonly step = signal<1 | 2>(1);
  protected readonly form = new Submit();

  protected async next() {
    const name = this.household().trim();
    if (name && name !== this.auth.user()?.household) {
      const ok = await this.form.run(async () =>
        this.auth.user.set(await this.api.patch<User>('auth/me', { household: name })),
      );
      if (!ok) return;
    }
    const source = this.source();
    if (source === 'loan') await this.go('/kredyty/nowy');
    else if (source) this.step.set(2);
    else await this.go('/');
  }

  protected go(url: string) {
    return this.router.navigateByUrl(url);
  }
}
