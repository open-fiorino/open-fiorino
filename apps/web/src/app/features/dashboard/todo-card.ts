import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { Reminders } from '../../core/reminders';
import { featuresOf, pillarOf } from '../../shell/nav';
import {
  Announcer,
  Button,
  Card,
  DayLeaf,
  dayOfMonth,
  Envelope,
  Icon,
  money,
  Notice,
  Picture,
  Scene,
  Tick,
} from '../../ui';
import { type News, newsRow } from '../badges/model';
import { BadgeSigns } from '../badges/signs';
import { type Dashboard, nextPayment, SHOWN, type Todo, todos, withBadges } from './model';

/** How long the tick shows before the row folds, and how long it folds, in milliseconds. */
const TICKED = 750;
const FOLDS = 300;
/** The month of "Pay yourself first" or the week of the 52 weeks a step was ticked for. */
type Step = { month?: string; week?: number };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Things to do in one list: three of them, the rest on demand. Each row has a drawing and one button; what is paid
 * or done here gets a tick, folds away and can be brought back with "Cofnij" until the next action.
 */
@Component({
  selector: 'app-todo-card',
  imports: [Button, Card, DayLeaf, Envelope, Icon, Notice, Picture, RouterLink, Scene, Tick, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': 'quiet() && !list().length && !undo()' },
  template: `
    <ui-card [heading]="'dashboard.toDo' | transloco" data-testid="todo">
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (list().length) {
        <ul class="rows">
          @for (t of shown(); track t.key) {
            <li
              tabindex="-1"
              [attr.data-key]="t.key"
              [attr.data-pillar]="pillar(t)"
              [class.whole]="opens(t)"
              [class.ticked]="ticked() === t.key"
              [class.gone]="folding() === t.key"
              [attr.data-testid]="t.badge ? 'todo-' + t.badge : null"
            >
              <div class="fold">
                <div class="row">
                  <span class="mark" aria-hidden="true">
                    @if (t.picture) {
                      <ui-picture [of]="t.picture" drawn />
                    } @else if (t.tile) {
                      <ui-envelope
                        tiny
                        [name]="t.tile.name"
                        [value]="''"
                        [note]="''"
                        [icon]="t.tile.icon"
                        [color]="t.tile.color"
                        [over]="t.tile.over"
                        [level]="1"
                      />
                    } @else if (t.leaf) {
                      <ui-day-leaf [date]="t.leaf" />
                    } @else {
                      <span class="square"><ui-icon [name]="t.icon ?? 'bell'" [size]="24" /></span>
                    }
                    @if (ticked() === t.key) {
                      <ui-tick data-testid="tick" />
                    }
                  </span>
                  <span class="text">
                    <strong [title]="t.text">{{ t.text }}</strong>
                    @if (t.note) {
                      <span class="meta num" [class.bad]="t.bad" [title]="t.note">{{ t.note }}</span>
                    }
                  </span>
                  @if (ends(t)) {
                    <button
                      class="open"
                      uiButton="secondary"
                      type="button"
                      [busy]="busy() === t.key"
                      [attr.aria-label]="'dashboard.actionOf' | transloco: { action: t.action, text: t.text }"
                      (click)="end(t)"
                    >
                      {{ t.action }}
                    </button>
                  } @else if (t.link) {
                    <a
                      class="open"
                      uiButton="secondary"
                      [routerLink]="t.link"
                      [queryParams]="t.query"
                      [attr.aria-label]="'dashboard.actionOf' | transloco: { action: t.action, text: t.text }"
                      (click)="opened(t)"
                      >{{ t.action }}</a
                    >
                  }
                  @if (t.badge === 'news') {
                    <button
                      class="x"
                      type="button"
                      [attr.aria-label]="'dashboard.closeItem' | transloco: { text: t.text }"
                      (click)="closeNews()"
                    >
                      <ui-icon name="close" [size]="16" />
                    </button>
                  }
                </div>
              </div>
            </li>
          }
        </ul>
        @if (list().length > limit) {
          <button
            class="all"
            uiButton="link"
            [small]="true"
            type="button"
            [attr.aria-expanded]="all()"
            (click)="all.set(!all())"
          >
            {{
              all()
                ? ('dashboard.less' | transloco)
                : ('dashboard.more' | transloco: { count: list().length - limit })
            }}
          </button>
        }
      } @else {
        <div class="end" data-testid="all-done" data-pillar="saving">
          <ui-scene name="goalReached" [size]="140" drawn />
          <strong>{{ 'dashboard.allDone' | transloco }}</strong>
        </div>
        @if (next(); as n) {
          <div class="next" data-testid="next-payment" [attr.data-pillar]="n.loan ? 'debts' : 'saving'">
            <ui-day-leaf [date]="n.date" />
            <span class="text">
              <strong>{{ 'dashboard.nextPayment' | transloco: { name: n.name } }}</strong>
              <span class="meta num">{{
                'dashboard.remindOn' | transloco: { amount: amount(n.amount), day: dayOf(n.remindOn) }
              }}</span>
            </span>
          </div>
        }
      }
      @if (undo(); as u) {
        <div class="undo">
          <span>{{ u.said }}</span>
          <button
            uiButton="link"
            type="button"
            [busy]="busy() === u.todo.key"
            [attr.aria-label]="'dashboard.undoItem' | transloco: { text: u.todo.text }"
            (click)="back()"
          >
            {{ 'dashboard.undo' | transloco }}
          </button>
        </div>
      }
    </ui-card>
  `,
  styles: `
    :host([hidden]) {
      display: none;
    }
    ui-card {
      gap: 8px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-rows: 1fr;
      border-top: 1px solid var(--line);
      outline-offset: -2px;
    }
    li:first-child {
      border-top: 0;
    }
    .fold {
      min-height: 0;
      margin-right: -12px;
      padding-right: 12px;
      overflow: hidden;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 44px;
      padding: 10px 0;
    }
    .mark {
      position: relative;
      flex: none;
      width: 48px;
    }
    .square {
      display: grid;
      place-items: center;
      width: 48px;
      height: 52px;
      border-radius: var(--radius-s);
      background: var(--accent-soft);
      color: var(--accent);
    }
    ui-tick {
      position: absolute;
      inset: 0;
      background: var(--card);
    }
    .text {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-width: 0;
      line-height: 1.35;
    }
    .text > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .text strong {
      font-weight: 500;
    }
    .meta {
      color: var(--text-2);
      font-size: var(--type-s);
    }
    .bad {
      color: var(--err);
    }
    .x {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      margin: 0 -12px 0 -8px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
    }
    .x:hover {
      background: var(--sunk);
    }
    .all {
      align-self: flex-start;
    }
    .end {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 4px 0 12px;
      color: var(--text);
      font-size: var(--type-l);
    }
    .end strong {
      font-weight: 500;
    }
    .next {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    .undo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 48px;
      border-top: 1px solid var(--line);
      color: var(--text-2);
    }
    @media (prefers-reduced-motion: no-preference) {
      li.gone {
        grid-template-rows: 0fr;
        opacity: 0;
        transition:
          grid-template-rows 0.3s ease,
          opacity 0.25s;
      }
    }
  `,
})
export class TodoCard {
  readonly data = input.required<Dashboard>();
  /** Shown only with something to do. */
  readonly quiet = input(false);
  /** A step was marked as done or undone, so the numbers changed. */
  readonly changed = output();
  protected readonly canWrite = inject(Auth).canWrite;
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  private readonly reminders = inject(Reminders);
  private readonly announcer = inject(Announcer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly limit = SHOWN;
  private readonly signs = inject(BadgeSigns);
  private readonly news = get<News>(() =>
    this.features.uses('badges') ? { url: 'badges/news' } : undefined,
  );
  private readonly newsClosed = signal(false);
  /** The closest rule never met, unless it was put off or closed. */
  private readonly closest = computed(() => {
    const s = this.signs.on();
    const rule = s?.closest && s.rules?.find((r) => r.id === s.closest!.id);
    return rule && s.closest ? { rule, key: s.closest.key } : null;
  });
  /** Rows ended here, kept out until the list that comes next leaves them out too, or they are undone. */
  private readonly ended = signal<ReadonlySet<string>>(new Set());
  protected readonly list = computed(() =>
    withBadges(
      todos(this.data(), this.reminders.state()?.due ?? [], this.canWrite()),
      this.newsClosed() || !this.news.hasValue() ? null : newsRow(this.news.value()),
      this.closest(),
    ).filter(
      (t) => !this.ended().has(t.key) && (!t.link || featuresOf(t.link).every((f) => this.features.on(f))),
    ),
  );
  protected readonly next = computed(() => nextPayment(this.data(), this.reminders.state()?.off ?? []));
  protected readonly all = signal(false);
  protected readonly shown = computed(() => (this.all() ? this.list() : this.list().slice(0, SHOWN)));
  protected readonly busy = signal('');
  protected readonly error = signal('');
  protected readonly ticked = signal('');
  protected readonly folding = signal('');
  /** The last thing ended here, until the next action or leaving the screen. */
  protected readonly undo = signal<{ todo: Todo; said: string; step: Step } | null>(null);
  /** Where the focus goes once the screen shows it: "Cofnij", or a row brought back. */
  private readonly focus = signal<string | null>(null);
  protected readonly amount = (x: number) => money(x);
  protected readonly dayOf = dayOfMonth;

  constructor() {
    void this.signs.load(true);
    afterRenderEffect(() => {
      const at = this.focus();
      this.shown();
      this.undo();
      if (at === null) return;
      const target = this.host.querySelector<HTMLElement>(
        at === 'undo' ? '.undo button' : `li[data-key="${CSS.escape(at)}"]`,
      );
      if (!target) return;
      target.focus();
      this.focus.set(null);
    });
  }

  protected pillar(t: Todo): string {
    return (t.pillar !== undefined ? t.pillar : t.link ? pillarOf(t.link) : null) ?? '';
  }

  /** Ended here: a reminder by anyone, a step of saving only by those who may change the data. */
  protected ends(t: Todo): boolean {
    return t.done === 'reminder' || (!!t.done && this.canWrite());
  }

  protected opens(t: Todo): boolean {
    return this.ends(t) || !!t.link;
  }

  /** A reminder without an end of its own ends once its screen is opened. */
  protected opened(t: Todo) {
    this.undo.set(null);
    if (t.ends) for (const key of t.reminders ?? []) void this.reminders.close(key).catch(() => undefined);
  }

  /** The news were heard: the row goes, and so do they. */
  protected closeNews() {
    this.undo.set(null);
    this.newsClosed.set(true);
    void this.api.post('badges/seen').catch(() => undefined);
  }

  /** Paid, done or set aside: a tick, the row folds, and "Cofnij" stands below the list. */
  protected end(t: Todo) {
    if (this.busy()) return;
    return this.run(t.key, async () => {
      this.undo.set(null);
      const m = this.data().methods;
      const step: Step =
        t.done === 'payFirst'
          ? { month: m.payFirst!.month }
          : t.done === 'week52'
            ? { week: m.week52!.week! }
            : {};
      await this.mark(t, step, true);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.ticked.set(t.key);
        await wait(TICKED);
        this.folding.set(t.key);
        await wait(FOLDS);
      }
      this.ended.update((s) => new Set([...s, t.key]));
      this.ticked.set('');
      this.folding.set('');
      const said = t.said ?? t.text;
      this.undo.set({ todo: t, said, step });
      this.announcer.say(said);
      this.focus.set('undo');
      if (t.done === 'reminder') await this.reminders.load(true);
      else this.changed.emit();
    });
  }

  /** "Cofnij": the row comes back where it was. */
  protected back() {
    const u = this.undo();
    if (!u || this.busy()) return;
    return this.run(u.todo.key, async () => {
      await this.mark(u.todo, u.step, false);
      this.undo.set(null);
      this.ended.update((s) => new Set([...s].filter((k) => k !== u.todo.key)));
      if (this.list().findIndex((t) => t.key === u.todo.key) >= SHOWN) this.all.set(true);
      this.announcer.say(tr('dashboard.undone', { text: u.todo.text }));
      this.focus.set(u.todo.key);
      if (u.todo.done !== 'reminder') this.changed.emit();
    });
  }

  private async mark(t: Todo, step: Step, done: boolean) {
    if (t.done === 'reminder') {
      for (const key of t.reminders ?? [])
        await (done ? this.reminders.close(key, false) : this.reminders.reopen(key));
      return;
    }
    await this.api.post(t.done === 'payFirst' ? 'savings/pay-first' : 'savings/week52', { ...step, done });
  }

  private async run(key: string, what: () => Promise<void>) {
    this.busy.set(key);
    this.error.set('');
    try {
      await what();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set('');
  }
}
