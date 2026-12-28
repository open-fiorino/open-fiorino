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
import { today } from '../../core/today';
import { featuresOf } from '../../shell/nav';
import { Announcer, Button, Card, DayLeaf, dayOfMonth, Icon, money, Notice, Picture, Scene } from '../../ui';
import { type News, newsRow } from '../badges/model';
import { BadgeSigns } from '../badges/signs';
import {
  type Dashboard,
  type Good,
  goodThings,
  type Lower,
  nextPayment,
  pillarOfTodo,
  SHOWN,
  type Todo,
  todos,
} from './model';
import { tickAndFold, TodoRow } from './todo-row';

/** The month of "Pay yourself first" or the week of the 52 weeks a step was ticked for. */
type Step = { month?: string; week?: number };

/**
 * Things to do in one list: three of them, the rest on demand. Each row has a drawing and one button; what is paid
 * or done here gets a tick, folds away and can be brought back with "Cofnij" until the next action. Below them
 * stands one good thing at a time, which is not a thing to do.
 */
@Component({
  selector: 'app-todo-card',
  imports: [Button, Card, DayLeaf, Icon, Notice, Picture, RouterLink, Scene, TodoRow, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': 'quiet() && !list().length && !undo() && !good()' },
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
              [attr.data-pillar]="pillarOfTodo(t)"
              [class.whole]="opens(t)"
            >
              <app-todo-row
                [todo]="t"
                [ends]="ends(t)"
                [busy]="busy() === t.key"
                [ticked]="ticked() === t.key"
                [gone]="folding() === t.key"
                (end)="end(t)"
                (opened)="opened(t)"
              />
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
      @if (good(); as g) {
        <div class="good" data-testid="good" [attr.data-kind]="g.kind">
          <a class="go" [routerLink]="g.link" [queryParams]="g.query" (click)="openGood(g)">
            <span class="art" aria-hidden="true" [class.pale]="g.kind === 'rule'">
              @if (g.bars; as b) {
                <span class="bars"
                  ><i [style.height.%]="b[0] * 100"></i><i [style.height.%]="b[1] * 100"></i
                ></span>
              } @else if (g.picture) {
                <ui-picture [of]="g.picture" [drawn]="g.kind === 'news'" />
              }
            </span>
            <span class="text">
              <strong>{{ g.title }}</strong>
              <span class="meta num">{{ g.line }}</span>
            </span>
          </a>
          <button
            class="x"
            type="button"
            [attr.aria-label]="'dashboard.closeItem' | transloco: { text: g.title }"
            (click)="closeGood(g)"
          >
            <ui-icon name="close" [size]="18" />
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
      border-top: 1px solid var(--line);
      outline-offset: -2px;
    }
    li:first-child {
      border-top: 0;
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
    .undo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 48px;
      border-top: 1px solid var(--line);
      color: var(--text-2);
    }
    .good {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 8px -24px -24px;
      padding: 8px 12px 8px 24px;
      border-top: 1px solid var(--line);
      border-radius: 0 0 var(--radius) var(--radius);
      background: var(--sunk);
    }
    .go {
      display: flex;
      flex: 1 1 0;
      align-items: center;
      gap: 12px;
      min-width: 0;
      min-height: 48px;
      border-radius: var(--radius-s);
      color: var(--text);
      text-decoration: none;
    }
    .go:hover strong {
      text-decoration: underline;
    }
    .go .text > * {
      white-space: normal;
    }
    .art {
      flex: none;
      width: 48px;
    }
    .pale ui-picture {
      opacity: 0.38;
    }
    .bars {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: 6px;
      height: 44px;
    }
    .bars i {
      width: 14px;
      border-radius: var(--radius-xs) var(--radius-xs) 2px 2px;
      background: var(--field);
    }
    .bars i + i {
      background: var(--up);
    }
    .x {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
    }
    .x:hover {
      background: var(--card);
    }
    @media (max-width: 760px) {
      .good {
        margin: 8px -16px -16px;
        padding: 8px 8px 8px 16px;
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
  private readonly lower = get<{ lower: Lower | null }>(() =>
    this.features.on('saving') ? { url: 'dashboard/lower', query: { day: today() } } : undefined,
  );
  /** Good things closed here, kept out until the answers that come next leave them out too. */
  private readonly closed = signal<ReadonlySet<string>>(new Set());
  /** The closest rule never met, unless it was put off or closed. */
  private readonly closest = computed(() => {
    const s = this.signs.on();
    const rule = s?.closest && s.rules?.find((r) => r.id === s.closest!.id);
    return rule && s.closest ? { rule, key: s.closest.key } : null;
  });
  /** Rows ended here, kept out until the list that comes next leaves them out too, or they are undone. */
  private readonly ended = signal<ReadonlySet<string>>(new Set());
  private readonly allowed = (link?: string) => !link || featuresOf(link).every((f) => this.features.on(f));
  protected readonly list = computed(() =>
    todos(this.data(), this.reminders.state()?.due ?? [], this.canWrite()).filter(
      (t) => !this.ended().has(t.key) && this.allowed(t.link),
    ),
  );
  /** One good thing at a time; "x" brings the next one. */
  protected readonly good = computed(
    () =>
      goodThings(
        this.news.hasValue() ? newsRow(this.news.value()) : null,
        this.lower.hasValue() ? (this.lower.value()?.lower ?? null) : null,
        this.closest(),
      ).find((g) => !this.closed().has(g.key) && this.allowed(g.link)) ?? null,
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
  protected readonly pillarOfTodo = pillarOfTodo;

  constructor() {
    void this.signs.load(true);
    afterRenderEffect(() => {
      const at = this.focus();
      this.shown();
      this.undo();
      this.good();
      if (at === null) return;
      const target = this.host.querySelector<HTMLElement>(
        at === 'undo' ? '.undo button' : at === 'good' ? '.good .x' : `li[data-key="${CSS.escape(at)}"]`,
      );
      if (!target) {
        if (at === 'good') this.focus.set(null);
        return;
      }
      target.focus();
      this.focus.set(null);
    });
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

  /** Opening news or lower spending ends them; the closest rule stays until it is met or closed. */
  protected openGood(g: Good) {
    if (g.kind === 'rule') return;
    this.closed.update((s) => new Set([...s, g.key]));
    this.ending(g);
  }

  /** "x": this one goes for good and the next one shows. */
  protected closeGood(g: Good) {
    this.undo.set(null);
    this.closed.update((s) => new Set([...s, g.key]));
    this.ending(g);
    this.focus.set('good');
  }

  private ending(g: Good) {
    const done = g.kind === 'news' ? this.api.post('badges/seen') : this.reminders.close(g.key, false);
    void done.catch(() => undefined);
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
      await tickAndFold(t.key, this.ticked, this.folding);
      this.ended.update((s) => new Set([...s, t.key]));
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
