import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  type Params,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, map, tap } from 'rxjs';
import { errorText } from '../core/api';
import { Auth } from '../core/auth';
import { feature, Features, type FeatureId } from '../core/features';
import { type DueReminder, Reminders } from '../core/reminders';
import { Avatar, Button, Dialog, Icon, Notice, plural } from '../ui';
import { ACCOUNT, at, currentOf, entriesOf, featuresOf, FEEDBACK, NAV, type NavItem, pillarOf } from './nav';
import { WhoseMenu } from './whose';
import { Search } from './search';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-shell',
  imports: [
    TranslocoPipe,
    Avatar,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Icon,
    Button,
    Dialog,
    Notice,
    WhoseMenu,
    Search,
  ],
  host: { '(document:keydown)': 'shortcut($event)', '[attr.data-pillar]': 'pillar()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#content" (click)="$event.preventDefault(); main.focus()">{{
      'shell.skipToContent' | transloco
    }}</a>
    <nav class="side" [attr.aria-label]="'shell.mainNavigation' | transloco">
      <a class="brand" routerLink="/"
        ><img src="favicon.svg" width="32" height="32" alt="" /><span
          >{{ 'common.brand' | transloco
          }}<small [title]="user()?.household ?? ''">{{ user()?.household }}</small></span
        ></a
      >
      <app-whose />
      <div class="groups">
        @for (g of nav(); track g.items[0].path) {
          <div class="group" [class.pillar]="g.pillar" [attr.data-pillar]="g.pillar">
            @if (g.heading) {
              <span class="heading">
                @if (g.icon) {
                  <ui-icon [name]="g.icon" />
                }
                <strong>{{ g.heading }}</strong>
                @if (dueIn().get(g.heading); as due) {
                  <button
                    type="button"
                    class="bell"
                    data-testid="menu-reminders"
                    [title]="textsOf(due)"
                    [attr.aria-label]="remindersText(due.length) + ': ' + textsOf(due)"
                    (click)="openDue(due)"
                  >
                    <ui-icon name="bell" [size]="16" />{{ due.length }}
                  </button>
                }
                @if (g.settings; as s) {
                  <a
                    class="gear"
                    [routerLink]="s.path"
                    routerLinkActive="on"
                    ariaCurrentWhenActive="page"
                    [attr.aria-label]="s.label"
                    [title]="s.label"
                    ><ui-icon name="gear"
                  /></a>
                }
              </span>
            }
            @for (i of entries(g.items); track i.path) {
              <a
                [routerLink]="i.path"
                [queryParams]="i.flat ? kept() : null"
                [class.on]="i.path === current() && !i.tabs"
                [class.open]="i.tabs && within(i.path)"
                [attr.aria-current]="i.path === current() && !i.tabs ? 'page' : null"
              >
                @if (!g.pillar) {
                  <ui-icon [name]="i.icon" />
                }
                {{ i.label }}
              </a>
              @if (dueIn().get(i.path); as due) {
                <button
                  type="button"
                  class="bell beside"
                  data-testid="menu-reminders"
                  [title]="textsOf(due)"
                  [attr.aria-label]="remindersText(due.length) + ': ' + textsOf(due)"
                  (click)="openDue(due)"
                >
                  <ui-icon name="bell" [size]="16" />{{ due.length }}
                </button>
              }
              @if (i.tabs && within(i.path)) {
                @for (t of i.tabs; track t.path) {
                  <a
                    class="sub"
                    [routerLink]="t.path"
                    [queryParams]="kept()"
                    [class.on]="t.path === current()"
                    [attr.aria-current]="t.path === current() ? 'page' : null"
                    >{{ t.label }}</a
                  >
                }
              }
            }
          </div>
        }
      </div>
      <div class="foot">
        <div class="group">
          <a [routerLink]="feedback.path" routerLinkActive="on" ariaCurrentWhenActive="page"
            ><ui-icon [name]="feedback.icon" />{{ feedback.label }}</a
          >
        </div>
        <div class="user">
          <a
            class="me"
            routerLink="/settings/account"
            routerLinkActive="on"
            ariaCurrentWhenActive="page"
            [title]="'shell.accountSettings' | transloco"
          >
            <ui-avatar [name]="user()?.name ?? ''" [tone]="tone()" [size]="34" />
            <span
              ><strong>{{ user()?.name }}</strong
              ><span class="meta" [title]="user()?.email ?? ''">{{ user()?.email }}</span></span
            >
            <ui-icon name="gear" [size]="18" />
            <span class="visually-hidden">{{ 'shell.accountSettings' | transloco }}</span>
          </a>
          <button
            uiButton="icon"
            type="button"
            [attr.aria-label]="'shell.signOut' | transloco"
            [title]="'shell.signOut' | transloco"
            (click)="auth.logout()"
          >
            <ui-icon name="logout" />
          </button>
        </div>
      </div>
    </nav>
    <main #main id="content" tabindex="-1" [attr.data-pillar]="pillar()">
      @if (offHere(); as f) {
        <ui-notice class="switch" data-testid="feature-off">
          <p>
            {{
              'shell.featureOff'
                | transloco
                  : {
                      word: f.kind === 'pillar' ? ('shell.pillar' | transloco) : ('shell.addon' | transloco),
                      label: f.label,
                    }
            }}
          </p>
          <button uiButton="secondary" [small]="true" type="button" (click)="turnOn(f.id)">
            {{ 'shell.turnOnFeature' | transloco: { label: f.label } }}
          </button>
        </ui-notice>
      }
      @for (f of proposals(); track f.id) {
        <ui-notice class="switch" kind="warning" data-testid="feature-proposal">
          <p>
            {{
              'shell.dataForFeatureOff'
                | transloco
                  : {
                      word:
                        f.kind === 'pillar'
                          ? ('shell.pillarGenitive' | transloco)
                          : ('shell.addonGenitive' | transloco),
                      label: f.label,
                    }
            }}
          </p>
          <span class="row">
            <button uiButton [small]="true" type="button" (click)="turnOn(f.id)">
              {{ 'shell.turnOnFeature' | transloco: { label: f.label } }}
            </button>
            <button uiButton="link" [small]="true" type="button" (click)="notNow(f.id)">
              {{ 'shell.notNow' | transloco }}
            </button>
          </span>
        </ui-notice>
      }
      @if (switchError()) {
        <ui-notice kind="error" class="switch">{{ switchError() }}</ui-notice>
      }
      <router-outlet />
    </main>
    <nav class="bar" [attr.aria-label]="'shell.navigation' | transloco">
      @for (i of bar(); track i.path) {
        <a [routerLink]="i.path" routerLinkActive="on" ariaCurrentWhenActive="page" (click)="readDue(i.path)"
          ><ui-icon [name]="i.icon" [size]="22" /><span>{{ i.label }}</span>
          @if (i.path === '/dashboard' && dueCount()) {
            <span class="dot" data-testid="bar-reminders"
              ><span aria-hidden="true">{{ dueCount() }}</span
              ><span class="visually-hidden">{{ remindersText(dueCount()) }}</span></span
            >
          }
        </a>
      }
      <button type="button" (click)="more.set(true)">
        <ui-icon name="more" [size]="22" /><span>{{ 'shell.more' | transloco }}</span>
      </button>
    </nav>
    <ui-dialog [heading]="user()?.household ?? ('shell.menu' | transloco)" [(open)]="more">
      <div class="sheet">
        <app-whose />
        <button type="button" (click)="more.set(false); searching.set(true)">
          <ui-icon name="search" />{{ 'shell.searchOrAsk' | transloco }}
        </button>
      </div>
      @for (g of rest(); track g.heading ?? g.items[0]?.path) {
        <div class="sheet group" [class.pillar]="g.pillar" [attr.data-pillar]="g.pillar">
          @if (g.heading) {
            <span class="heading">
              @if (g.icon) {
                <ui-icon [name]="g.icon" />
              }
              <strong>{{ g.heading }}</strong>
              @if (g.settings; as s) {
                <a class="gear" [routerLink]="s.path" [attr.aria-label]="s.label" (click)="more.set(false)"
                  ><ui-icon name="gear"
                /></a>
              }
            </span>
          }
          <div class="tiles">
            @for (i of g.items; track i.path) {
              <a [routerLink]="i.path" (click)="more.set(false)">
                @if (!g.pillar) {
                  <ui-icon [name]="i.icon" />
                }
                {{ i.label }}</a
              >
            }
          </div>
        </div>
      }
      <div class="sheet sheet-foot">
        <a routerLink="/settings/account" (click)="more.set(false)"
          ><ui-icon name="gear" />{{ 'shell.accountSettings' | transloco }}
          <span class="meta mail">{{ user()?.email }}</span></a
        >
        <a [routerLink]="feedback.path" (click)="more.set(false)"
          ><ui-icon [name]="feedback.icon" />{{ feedback.label }}</a
        >
        <button type="button" (click)="more.set(false); auth.logout()">
          <ui-icon name="logout" />{{ 'shell.signOut' | transloco }}
        </button>
      </div>
    </ui-dialog>
    <ui-dialog [heading]="'dashboard.reminders' | transloco" [(open)]="pickingOpen">
      <ul class="due">
        @for (r of picking(); track r.key) {
          <li>
            <span>{{ r.text }}</span>
            @if (r.link) {
              <a uiButton="secondary" [small]="true" [routerLink]="r.link" (click)="pickingOpen.set(false)">{{
                r.action
              }}</a>
            }
          </li>
        }
      </ul>
    </ui-dialog>
    <app-search [(open)]="searching" [screens]="screens()" />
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
      padding: 22px 0 0;
      border-right: 1px solid var(--line);
    }
    .side > .brand,
    .side > app-whose {
      margin: 0 16px;
    }
    .brand > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.15;
    }
    .brand small {
      overflow: hidden;
      color: var(--text-2);
      font-size: var(--type-s);
      font-weight: 400;
      line-height: 1.3;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* The logo above and the profile below stay; only the menu between them scrolls. */
    .groups {
      position: relative;
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: inherit;
      min-height: 0;
      padding: 2px 16px 12px;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
    .foot {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 16px 14px;
      border-top: 1px solid var(--line);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 2px 10px 0;
      font-size: var(--type-xl);
      font-weight: 500;
      text-decoration: none;
    }
    .group,
    .sheet {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    /* A pillar has its icon and name on top and its screens hang on a line; other entries are plain. */
    .heading {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 36px;
      padding-left: 10px;
    }
    .heading > ui-icon {
      color: var(--accent);
    }
    .heading strong {
      font-size: var(--type-m);
    }
    .group .gear {
      justify-content: center;
      width: 36px;
      min-height: 36px;
      margin-left: auto;
      padding: 0;
      color: var(--text-2);
    }
    .group .gear.on {
      color: var(--accent);
    }
    .group a,
    .sheet a,
    .sheet button {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 10px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
      text-decoration: none;
    }
    .side .group a {
      scroll-margin: 16px;
      min-height: 40px;
    }
    @media (max-height: 960px) and (pointer: fine) {
      .side {
        gap: 10px;
        padding-top: 16px;
      }
      .side .group a {
        min-height: 34px;
      }
    }
    .group a:hover,
    .sheet a:hover,
    .sheet button:hover {
      background: var(--sunk);
      color: var(--text);
    }
    .pillar > a,
    .pillar .tiles a {
      position: relative;
      margin-left: 18px;
      padding-left: 20px;
      border-radius: 0 var(--radius-s) var(--radius-s) 0;
    }
    .pillar > a::before,
    .pillar .tiles a::before {
      content: '';
      position: absolute;
      inset: -1px auto -1px 0;
      width: 1px;
      background: var(--line);
    }
    .pillar > a.on::before {
      width: 2px;
      background: var(--accent);
    }
    .group a.on {
      background: color-mix(in srgb, var(--text) 6%, transparent);
      color: var(--text);
      font-weight: 500;
    }
    .group a.open {
      color: var(--text);
      font-weight: 500;
    }
    .pillar > a.sub {
      min-height: 34px;
      padding-left: 36px;
    }
    .user {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .user button {
      flex: none;
    }
    .me {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 6px 8px 6px 10px;
      border-radius: var(--radius-s);
      color: var(--text-2);
      text-decoration: none;
    }
    .me:hover,
    .me.on {
      background: var(--sunk);
    }
    .me ui-icon {
      flex: none;
    }
    .me strong {
      color: var(--text);
    }
    .me > span:not(.visually-hidden) {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    .me > span > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bell {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      min-height: 28px;
      padding: 0 8px;
      border: 0;
      border-radius: var(--round);
      background: var(--warn-soft);
      color: var(--warn);
      font-size: var(--type-s);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .bell:hover {
      background: color-mix(in srgb, var(--caution) 40%, #fff);
    }
    .group {
      position: relative;
    }
    /* A plain entry is a link, so its bell stands over its right end. */
    .bell.beside {
      align-self: flex-end;
      margin: -34px 8px 6px 0;
      z-index: 1;
    }
    .due {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .due li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .sheet-foot {
      position: sticky;
      bottom: 0;
      margin: 0 calc(-1 * var(--dialog-pad)) calc(-1 * var(--dialog-pad));
      padding: 8px var(--dialog-pad) 12px;
      background: var(--card);
      border-top: 1px solid var(--line);
    }
    .tiles {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .sheet-foot button {
      white-space: nowrap;
    }
    .mail {
      min-width: 0;
      margin-left: auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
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
      .side {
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
        border-radius: var(--radius-l);
        background: rgb(255 255 255 / 0.72);
        box-shadow:
          0 8px 30px rgb(23 21 28 / 0.16),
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
        border-radius: var(--radius-l);
        background: none;
        color: var(--text-2);
        font-size: var(--type-xs);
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
        border-radius: var(--round);
        background: var(--warn-soft);
        color: var(--warn);
        font-size: var(--type-xs);
        font-weight: 500;
        line-height: 18px;
        text-align: center;
      }
      .bar > .on ui-icon {
        color: var(--accent);
      }
      .bar > .on {
        background: color-mix(in srgb, var(--accent) 12%, transparent);
        color: var(--text);
        font-weight: 500;
      }
    }
  `,
})
export class Shell {
  protected readonly auth = inject(Auth);
  protected readonly user = this.auth.user;
  private readonly whoseMenu = viewChild(WhoseMenu);
  protected readonly tone = computed(() => this.whoseMenu()?.myTone() ?? 0);
  protected readonly features = inject(Features);
  protected readonly more = signal(false);
  protected readonly searching = signal(false);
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
  protected readonly feedback = FEEDBACK;
  protected readonly pillar = computed(() => pillarOf(this.url()));
  protected readonly nav = computed(() =>
    NAV.filter((g) => this.features.on(g.feature))
      .map((g) => ({ ...g, items: g.items.filter((i) => this.features.on(i.feature)) }))
      .filter((g) => g.items.length),
  );
  protected readonly all = computed(() => this.nav().flatMap((g) => g.items));
  protected readonly screens = computed(() => [
    ...this.all(),
    ...this.nav().flatMap((g): NavItem[] => (g.settings ? [g.settings] : [])),
    ACCOUNT,
    FEEDBACK,
  ]);
  protected readonly reminders = inject(Reminders);
  private readonly unseen = computed(() => (this.reminders.state()?.due ?? []).filter((r) => !r.seen));
  /** Reminders not opened yet by menu heading (or by the screen, in the group without one). */
  protected readonly dueIn = computed(() => {
    const lists = new Map<string, DueReminder[]>();
    for (const r of this.unseen()) {
      const path = r.link ?? '/dashboard';
      const group = NAV.find((g) => g.items.some((i) => at(path, i.path)));
      const key = group?.heading ?? group?.items[0]?.path ?? '/dashboard';
      lists.set(key, [...(lists.get(key) ?? []), r]);
    }
    return lists;
  });
  protected readonly dueCount = computed(() => this.unseen().length);
  /** Several reminders of one place, to pick from. */
  protected readonly picking = signal<DueReminder[]>([]);
  protected readonly pickingOpen = signal(false);
  protected textsOf(due: DueReminder[]) {
    return due.map((r) => r.text).join('\n');
  }
  /** One reminder leads straight to its screen; more of them, or one without a screen, show their words. */
  protected openDue(due: DueReminder[]) {
    void this.reminders.see(due.map((r) => r.key));
    const [only] = due;
    if (due.length === 1 && only!.link) void this.router.navigateByUrl(only!.link);
    else {
      this.picking.set(due);
      this.pickingOpen.set(true);
    }
  }
  /** The bar of a phone counts them on the dashboard, which lists every one in full. */
  protected readDue(path: string) {
    if (path === '/dashboard') void this.reminders.see(this.unseen().map((r) => r.key));
  }
  protected remindersText(n: number) {
    return plural(n, 'shell.reminderCount');
  }
  /** A screen opened by its address while its pillar or add-on is off: it still works and offers to switch on. */
  protected readonly offHere = computed(() => {
    const id = this.features.layout() && featuresOf(this.url()).find((f) => !this.features.on(f));
    return id ? feature(id) : null;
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
  /** The menu without what the bar already shows; a flat section in the bar leaves its other screens. */
  protected readonly rest = computed(() => {
    const shown = new Set(this.bar().map((i) => i.path));
    return (
      this.nav()
        .map((g) => ({ ...g, items: entriesOf(g.items).filter((i) => !shown.has(i.path)) }))
        // A group with nothing left keeps its settings here.
        .filter((g) => g.items.length || g.settings)
    );
  });
  protected readonly entries = entriesOf;
  protected readonly current = computed(() => currentOf(this.url(), this.screens()));
  /** Picks of the open section, so its screens show the same accounts or month. */
  protected readonly kept = computed<Params>(() => {
    const keep = this.all().find((i) => at(this.url(), i.path))?.keep ?? [];
    const query = this.router.parseUrl(this.url()).queryParams;
    return Object.fromEntries(keep.filter((k) => query[k]).map((k) => [k, query[k]]));
  });
  protected within(path: string) {
    return at(this.url(), path);
  }

  constructor() {
    void this.reminders.load(true);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // The menu scrolls on a low screen; the open entry stays in sight.
    afterRenderEffect(() => {
      if (this.current()) host.querySelector('.groups a.on')?.scrollIntoView({ block: 'nearest' });
    });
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
