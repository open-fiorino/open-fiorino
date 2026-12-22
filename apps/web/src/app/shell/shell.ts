import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, type Params, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map, tap } from 'rxjs';
import { errorText } from '../core/api';
import { Auth } from '../core/auth';
import { focusOn } from '../core/focus';
import { feature, Features, type FeatureId } from '../core/features';
import { type DueReminder, Reminders } from '../core/reminders';
import { Settled } from '../core/settled';
import { Announcer, Button, Dialog, Icon, Notice, plural, Logo, Skeleton } from '../ui';
import { ACCOUNT, ASIDE, CREST, currentOf, featuresOf, NAV, type NavItem, pillarOf } from './nav';
import { keptFrom, screenOf } from './path';
import { Phone } from './phone';
import { ShellNotices } from './notices';
import { PersonMenu } from './person-menu';
import { PhoneMenu } from './phone-menu';
import { VersionLine } from './version-line';
import { WhoseMenu } from './whose';
import { Search } from './search';
import { TranslocoPipe } from '@jsverse/transloco';

const pathOf = (url: string) => url.split(/[?#]/)[0]!;

@Component({
  selector: 'app-shell',
  imports: [
    Logo,
    TranslocoPipe,
    RouterOutlet,
    RouterLink,
    Icon,
    Button,
    Dialog,
    Notice,
    PersonMenu,
    PhoneMenu,
    WhoseMenu,
    Search,
    Skeleton,
    VersionLine,
  ],
  host: { '(document:keydown)': 'shortcut($event)', '[attr.data-pillar]': 'pillar()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#content" (click)="$event.preventDefault(); main.focus()">{{
      'shell.skipToContent' | transloco
    }}</a>
    <nav class="side" [attr.aria-label]="'shell.mainNavigation' | transloco">
      <a class="brand" routerLink="/"
        ><ui-logo /><span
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
              </span>
            }
            @for (i of g.items; track i.path) {
              <a
                [routerLink]="i.path"
                [queryParams]="picksFor(i)"
                [class.on]="i.path === current()"
                [class.rung]="dueIn().has(i.path)"
                [attr.aria-current]="i.path === current() ? 'page' : null"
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
            }
          </div>
        }
      </div>
    </nav>
    <main #main id="content" tabindex="-1" [attr.data-pillar]="pillar()" [style.--me.px]="person()?.width()">
      <app-person-menu class="person" [tone]="tone()" />
      <div class="page" [class.waiting]="!settled.ready()">
        @if (!settled.ready()) {
          <ui-skeleton class="wait" [lines]="4" [block]="220" />
        }
        <router-outlet />
        <app-version-line />
      </div>
    </main>
    <ng-template #notices>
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
    </ng-template>
    <app-phone-menu
      [groups]="nav()"
      [url]="url()"
      [pillar]="pillar()"
      [due]="dueIn()"
      (search)="searching.set(true)"
      (openDue)="openDue($event)"
    />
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
      grid-template-columns: var(--side) minmax(0, 1fr);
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
      position: fixed;
      top: 0;
      left: 0;
      width: var(--side);
      display: flex;
      flex-direction: column;
      gap: 14px;
      z-index: 4;
      height: 100dvh;
    }
    /* The line beside the menu starts under the band. */
    .side::after {
      content: '';
      position: absolute;
      inset: var(--band) 0 0 auto;
      width: 1px;
      background: var(--line);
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
      color: var(--on-neon-2);
      font-size: var(--type-s);
      font-weight: 400;
      line-height: 1.3;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* The logo above stays; only the menu scrolls. */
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
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: none;
      height: var(--band);
      padding: 0 10px;
      color: var(--on-neon);
      font-size: var(--type-xl);
      font-weight: 500;
      text-decoration: none;
    }
    .group {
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
    .group a {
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
      }
      .side .group a {
        min-height: 34px;
      }
    }
    /* Room for the bell, so a long name goes to a second line instead of under it. */
    .group a.rung {
      padding-right: 56px;
    }
    .group a:hover {
      background: var(--sunk);
      color: var(--text);
    }
    .pillar > a {
      position: relative;
      margin-left: 18px;
      padding-left: 20px;
      border-radius: 0 var(--radius-s) var(--radius-s) 0;
    }
    .pillar > a::before {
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
    /* The header of a screen reaches the edges, so the space beside the content is inside. */
    main {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
      grid-column: 2;
      container-type: inline-size;
      min-width: 0;
      outline: 0;
    }
    .page,
    .person {
      --edge: max(36px, (100cqi - 1208px) / 2);
    }
    .page {
      display: flex;
      flex: 1;
      flex-direction: column;
      padding: 0 var(--edge) 20px;
    }
    /* At the end of the band of the screen, after its buttons, and there while the page scrolls. */
    .person {
      position: sticky;
      z-index: 5;
      top: calc((var(--band) - 38px) / 2);
      display: flex;
      justify-content: flex-end;
      height: 0;
      padding: 0 var(--edge);
      pointer-events: none;
    }
    /* The band before the first screen brings its own. */
    :host::before {
      content: '';
      position: absolute;
      z-index: -1;
      inset: 0 0 auto;
      height: var(--band);
      background: var(--neon-header);
    }
    .waiting {
      visibility: hidden;
    }
    .page {
      position: relative;
    }
    /* A quick answer shows no placeholder at all. */
    .wait {
      visibility: visible;
      position: absolute;
      inset: calc(var(--band) + 40px) var(--edge) auto;
      animation: come 0.2s 0.15s both;
    }
    @keyframes come {
      from {
        opacity: 0;
      }
    }
    .switch {
      margin-block: 20px;
    }
    .switch p {
      margin: 0 0 8px;
    }
    @media (max-width: 960px) {
      :host {
        display: block;
      }
      .side,
      .person,
      :host::before {
        display: none;
      }
      .page {
        --edge: 16px;
        padding-bottom: calc(104px + env(safe-area-inset-bottom));
      }
      .wait {
        top: 140px;
      }
    }
    @media (pointer: coarse) {
      .person {
        top: calc((var(--band) - 44px) / 2);
      }
    }
  `,
})
export class Shell {
  protected readonly auth = inject(Auth);
  protected readonly user = this.auth.user;
  private readonly whoseMenu = viewChild(WhoseMenu);
  protected readonly person = viewChild(PersonMenu);
  protected readonly tone = computed(() => this.whoseMenu()?.myTone() ?? 0);
  protected readonly features = inject(Features);
  protected readonly searching = signal(false);
  private readonly phone = inject(Phone);
  private readonly router = inject(Router);
  /** The screen shows at once, when it has its first data; only its header stands from the start. */
  protected readonly settled = inject(Settled);
  private path = '';
  /** Every navigation also asks again for the layout, so data added elsewhere shows its proposal. */
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      tap(() => {
        void this.features.load();
        void this.reminders.load();
        this.phone.visit(this.router.url);
        if (pathOf(this.router.url) !== this.path) this.settled.begin();
        this.path = pathOf(this.router.url);
        this.arrive();
      }),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly pillar = computed(() => pillarOf(this.url()));
  protected readonly nav = computed(() =>
    NAV.filter((g) => this.features.on(g.feature))
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (i) =>
            this.features.on(i.feature) && this.features.uses(i.method) && (!i.adults || this.auth.adult()),
        ),
      }))
      .filter((g) => g.items.length),
  );
  protected readonly all = computed(() => this.nav().flatMap((g) => g.items));
  protected readonly screens = computed(() => [
    ...this.all(),
    ...ASIDE.filter((i) => this.features.on(i.feature)),
    ...(this.features.uses(CREST.method) ? [CREST] : []),
    ACCOUNT,
  ]);
  protected readonly reminders = inject(Reminders);
  private readonly unseen = computed(() => (this.reminders.state()?.due ?? []).filter((r) => !r.seen));
  /** Reminders not opened yet by the menu entry they are about; those without one in the menu, by the dashboard. */
  protected readonly dueIn = computed(() => {
    const lists = new Map<string, DueReminder[]>();
    const entries = this.nav().flatMap((g) => g.items);
    for (const r of this.unseen()) {
      const key = (r.link && currentOf(r.link, entries)) || '/dashboard';
      lists.set(key, [...(lists.get(key) ?? []), r]);
    }
    return lists;
  });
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
  protected remindersText(n: number) {
    return plural(n, 'shell.reminderCount');
  }
  /** A screen opened by its address while its pillar or add-on is off: it still works and offers to switch on. */
  protected readonly offHere = computed(() => {
    // An agent can be connected also without the chat.
    if (this.url().includes('view=mcp')) return null;
    const id = this.features.layout() && featuresOf(this.url()).find((f) => !this.features.on(f));
    return id ? feature(id) : null;
  });
  protected readonly proposals = computed(() =>
    this.features.proposals().filter((f) => f.id !== this.offHere()?.id),
  );
  protected readonly switchError = signal('');
  protected readonly current = computed(() => currentOf(this.url(), [...this.all(), ACCOUNT]));
  /** Picks of the open screen, for the entries that show the same accounts. */
  protected picksFor(i: NavItem): Params | null {
    const here = this.all().find((x) => x.path === this.current());
    return i !== here && i.keep && i.keep === here?.keep
      ? keptFrom(this.url(), this.router.parseUrl(this.url()).queryParams)
      : null;
  }

  private readonly announcer = inject(Announcer);
  private screen = screenOf(this.router.url);
  /** A new screen takes the focus to its title, so a screen reader says where one is and Tab goes on from there. */
  private arrive() {
    const now = screenOf(this.router.url);
    const other = now !== this.screen;
    this.screen = now;
    if (other) this.announcer.screenOpened();
    setTimeout(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      const to = document.querySelector<HTMLElement>(
        other ? 'main h1' : lost ? 'app-header [aria-current=page]' : '#nothing',
      );
      if (to) focusOn(to);
    });
  }

  private readonly notices = viewChild.required<TemplateRef<unknown>>('notices');

  constructor() {
    void this.reminders.load(true);
    this.phone.visit(this.router.url);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const shown = inject(ShellNotices);
    effect(() => shown.template.set(this.notices()));
    // The menu scrolls on a low screen; the open entry stays in sight.
    afterRenderEffect(() => {
      if (this.current()) host.querySelector('.groups a.on')?.scrollIntoView({ block: 'nearest' });
    });
  }

  protected shortcut(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      this.phone.sheet.set(null);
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
