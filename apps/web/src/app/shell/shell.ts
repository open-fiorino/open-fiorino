import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map, tap } from 'rxjs';
import { errorText } from '../core/api';
import { Auth } from '../core/auth';
import { feature, Features, type FeatureId } from '../core/features';
import { Reminders } from '../core/reminders';
import { Button, Dialog, Icon, Notice, Pill, plural } from '../ui';
import { featureOf, NAV } from './nav';
import { WhoseMenu } from './whose';
import { Search } from './search';

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Icon,
    Button,
    Dialog,
    Notice,
    Pill,
    WhoseMenu,
    Search,
  ],
  host: { '(document:keydown)': 'shortcut($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#tresc" (click)="$event.preventDefault(); main.focus()">Przejdź do treści</a>
    <nav class="side" aria-label="Główna nawigacja">
      <a class="brand" routerLink="/"><img src="favicon.svg" width="30" height="30" alt="" />Bilans</a>
      <app-whose />
      @for (g of nav(); track g.heading) {
        <div class="group">
          @if (g.heading) {
            <span class="heading"
              >{{ g.heading }}
              @if (dueIn().get(g.heading); as n) {
                <ui-pill kind="warn" data-testid="menu-reminders"
                  ><span aria-hidden="true">{{ n }}</span
                  ><span class="visually-hidden">{{ remindersText(n) }}</span></ui-pill
                >
              }
            </span>
          }
          @for (i of g.items; track i.path) {
            <a [routerLink]="i.path" routerLinkActive="on" ariaCurrentWhenActive="page"
              ><ui-icon [name]="i.icon" />{{ i.label }}
              @if (dueIn().get(i.path); as n) {
                <ui-pill kind="warn" data-testid="menu-reminders"
                  ><span aria-hidden="true">{{ n }}</span
                  ><span class="visually-hidden">{{ remindersText(n) }}</span></ui-pill
                >
              }
            </a>
          }
        </div>
      }
      <div class="user">
        <span
          ><strong>{{ user()?.name }}</strong
          ><span class="meta" [title]="user()?.household ?? ''">{{ user()?.household }}</span></span
        >
        <button
          uiButton="icon"
          type="button"
          aria-label="Wyloguj się"
          title="Wyloguj się"
          (click)="auth.logout()"
        >
          <ui-icon name="logout" />
        </button>
      </div>
    </nav>
    <main #main id="tresc" tabindex="-1">
      <div class="top">
        <button type="button" class="find" aria-keyshortcuts="Control+K Meta+K" (click)="searching.set(true)">
          <ui-icon name="search" /><span>Szukaj albo zapytaj…</span><kbd>{{ keys }}</kbd>
        </button>
      </div>
      @if (offHere(); as f) {
        <ui-notice class="switch" data-testid="feature-off">
          <p>
            {{ f.kind === 'pillar' ? 'Filar' : 'Dodatek' }} „{{ f.label }}” jest wyłączony, więc tego ekranu
            nie ma w menu. Dane zostają.
          </p>
          <button uiButton="secondary" [small]="true" type="button" (click)="turnOn(f.id)">
            Włącz {{ f.label }}
          </button>
        </ui-notice>
      }
      @for (f of proposals(); track f.id) {
        <ui-notice class="switch" kind="warning" data-testid="feature-proposal">
          <p>
            Przybyły dane z wyłączonego {{ f.kind === 'pillar' ? 'filaru' : 'dodatku' }} „{{ f.label }}”.
            Włączyć go, żeby był w menu i na Pulpicie?
          </p>
          <span class="row">
            <button uiButton [small]="true" type="button" (click)="turnOn(f.id)">Włącz {{ f.label }}</button>
            <button uiButton="link" [small]="true" type="button" (click)="notNow(f.id)">Nie teraz</button>
          </span>
        </ui-notice>
      }
      @if (switchError()) {
        <ui-notice kind="error" class="switch">{{ switchError() }}</ui-notice>
      }
      <router-outlet />
    </main>
    <nav class="bar" aria-label="Nawigacja">
      @for (i of bar(); track i.path) {
        <a [routerLink]="i.path" routerLinkActive="on" ariaCurrentWhenActive="page"
          ><ui-icon [name]="i.icon" [size]="22" /><span>{{ i.label }}</span>
          @if (i.path === '/pulpit' && dueCount()) {
            <span class="dot" data-testid="bar-reminders"
              ><span aria-hidden="true">{{ dueCount() }}</span
              ><span class="visually-hidden">{{ remindersText(dueCount()) }}</span></span
            >
          }
        </a>
      }
      <button type="button" (click)="more.set(true)">
        <ui-icon name="more" [size]="22" /><span>Więcej</span>
      </button>
    </nav>
    <ui-dialog [heading]="user()?.household ?? 'Menu'" [(open)]="more">
      <div class="sheet">
        <app-whose />
        <button type="button" (click)="more.set(false); searching.set(true)">
          <ui-icon name="search" />Szukaj albo zapytaj
        </button>
        @for (i of rest(); track i.path) {
          <a [routerLink]="i.path" (click)="more.set(false)"><ui-icon [name]="i.icon" />{{ i.label }}</a>
        }
        <button type="button" (click)="more.set(false); auth.logout()">
          <ui-icon name="logout" />Wyloguj się
        </button>
      </div>
    </ui-dialog>
    <app-search [(open)]="searching" [screens]="all()" />
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 248px minmax(0, 1fr);
      min-height: 100dvh;
    }
    .skip {
      position: absolute;
      left: -999px;
    }
    .skip:focus {
      top: 8px;
      left: 8px;
      z-index: 10;
      padding: 8px 12px;
      background: var(--card);
    }
    .side {
      position: sticky;
      top: 0;
      display: flex;
      flex-direction: column;
      gap: 14px;
      height: 100dvh;
      padding: 22px 16px;
      overflow-y: auto;
      border-right: 1px solid var(--line);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 2px 10px 0;
      font-size: 1.375rem;
      font-weight: 700;
      text-decoration: none;
    }
    .group,
    .sheet {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .heading {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 12px 6px;
      color: var(--text-2);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .group a,
    .sheet a,
    .sheet button {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 44px;
      padding: 0 14px;
      border: 0;
      border-radius: 10px;
      background: none;
      color: var(--text-2);
      text-decoration: none;
    }
    .side .group a {
      min-height: 40px;
    }
    @media (max-height: 960px) and (pointer: fine) {
      .side {
        gap: 10px;
        padding-block: 16px;
      }
      .side .group a {
        min-height: 34px;
      }
      .side .heading {
        padding-bottom: 2px;
      }
    }
    .group a:hover,
    .sheet a:hover,
    .sheet button:hover {
      background: var(--sunk);
      color: var(--text);
    }
    .group a ui-pill {
      margin-left: auto;
    }
    .group a.on {
      background: var(--card);
      box-shadow: 0 0 0 1px var(--line);
      color: var(--text);
      font-weight: 600;
    }
    .user {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: auto;
      padding: 0 4px 0 12px;
    }
    .user button {
      flex: none;
    }
    .user > span > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .user > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    main {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      padding: 28px 36px 56px;
      outline: 0;
    }
    .bar {
      display: none;
    }
    .top {
      display: flex;
      margin: -8px 0 20px;
    }
    .find {
      display: flex;
      flex: 1 1 280px;
      align-items: center;
      gap: 10px;
      max-width: 420px;
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--card);
      color: var(--text-2);
      text-align: left;
    }
    .find:hover {
      border-color: var(--field);
      color: var(--text);
    }
    .find span {
      flex: 1;
    }
    .find kbd {
      padding: 1px 6px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--bg);
      font: inherit;
      font-size: 0.8125rem;
    }
    .switch {
      margin-bottom: 20px;
    }
    .switch p {
      margin: 0 0 8px;
    }
    @media (max-width: 960px) {
      :host {
        display: block;
      }
      .side,
      .top {
        display: none;
      }
      main {
        padding: 20px 16px calc(104px + env(safe-area-inset-bottom));
      }
      .bar {
        position: fixed;
        right: 16px;
        bottom: calc(12px + env(safe-area-inset-bottom));
        left: 16px;
        z-index: 5;
        display: flex;
        max-width: 520px;
        margin: 0 auto;
        padding: 6px;
        border: 1px solid rgb(255 255 255 / 0.7);
        border-radius: 24px;
        background: rgb(255 255 255 / 0.72);
        box-shadow:
          0 8px 30px rgb(19 22 28 / 0.16),
          inset 0 1px 0 rgb(255 255 255 / 0.9);
        backdrop-filter: blur(18px) saturate(1.6);
      }
      .bar > * {
        display: flex;
        flex: 1 1 0;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 0;
        min-height: 50px;
        padding: 0 2px;
        border: 0;
        border-radius: 18px;
        background: none;
        color: var(--text-2);
        font-size: 0.75rem;
        text-decoration: none;
      }
      .bar > a {
        position: relative;
      }
      .dot {
        position: absolute;
        top: 0;
        left: calc(50% + 10px);
        min-width: 18px;
        padding: 0 5px;
        border-radius: 99px;
        background: var(--warn-soft);
        color: var(--warn);
        font-size: 0.6875rem;
        font-weight: 700;
        line-height: 18px;
        text-align: center;
      }
      .bar > .on {
        background: rgb(19 22 28 / 0.08);
        color: var(--text);
        font-weight: 600;
      }
    }
  `,
})
export class Shell {
  protected readonly auth = inject(Auth);
  protected readonly user = this.auth.user;
  protected readonly features = inject(Features);
  protected readonly more = signal(false);
  protected readonly searching = signal(false);
  protected readonly keys = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';
  private readonly router = inject(Router);
  /** Every navigation also asks again for the layout, so data added elsewhere shows its proposal. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      tap(() => {
        void this.features.load();
        void this.reminders.load();
      }),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly nav = computed(() =>
    NAV.map((g) => ({ ...g, items: g.items.filter((i) => this.features.on(i.feature)) })).filter(
      (g) => g.items.length,
    ),
  );
  protected readonly all = computed(() => this.nav().flatMap((g) => g.items));
  protected readonly reminders = inject(Reminders);
  /** Today's reminders by menu heading (or by the screen, in the group without one). */
  protected readonly dueIn = computed(() => {
    const counts = new Map<string, number>();
    for (const r of this.reminders.state()?.due ?? []) {
      const path = r.link ?? '/pulpit';
      const group = NAV.find((g) => g.items.some((i) => path === i.path || path.startsWith(`${i.path}/`)));
      const key = group?.heading ?? group?.items[0]?.path ?? '/pulpit';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  });
  protected readonly dueCount = computed(() => this.reminders.state()?.due.length ?? 0);
  protected remindersText(n: number) {
    return plural(n, 'przypomnienie', 'przypomnienia', 'przypomnień');
  }
  /** A screen opened by its address while its pillar or add-on is off: it still works and offers to switch on. */
  protected readonly offHere = computed(() => {
    const id = featureOf(this.url());
    return id && this.features.layout() && !this.features.on(id) ? feature(id) : null;
  });
  protected readonly proposals = computed(() =>
    this.features.proposals().filter((f) => f.id !== this.offHere()?.id),
  );
  protected readonly switchError = signal('');
  protected readonly bar = computed(() =>
    this.all()
      .filter((i) => i.phone)
      .slice(0, 4),
  );
  protected readonly rest = computed(() => this.all().filter((i) => !this.bar().includes(i)));

  constructor() {
    void this.reminders.load(true);
  }

  protected shortcut(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      this.more.set(false);
      this.searching.set(true);
    }
  }

  protected turnOn(id: FeatureId) {
    return this.change(() => this.features.set({ [id]: true }));
  }

  protected notNow(id: FeatureId) {
    return this.change(() => this.features.later(id));
  }

  private async change(fn: () => Promise<void>) {
    this.switchError.set('');
    try {
      await fn();
    } catch (e) {
      this.switchError.set(errorText(e));
    }
  }
}
