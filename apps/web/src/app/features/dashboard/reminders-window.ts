import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText } from '../../core/api';
import { tr } from '../../core/i18n';
import { type DueReminder, Reminders } from '../../core/reminders';
import { today } from '../../core/today';
import { Announcer, Button, Dialog, Notice, Scene } from '../../ui';
import { pillarOfTodo, reminderRow, type Todo } from './model';
import { tickAndFold, TodoRow } from './todo-row';

/** The reminders of one place of the menu, as rows of the dashboard: ended here, or leading to their screens. */
@Component({
  selector: 'app-reminders-window',
  imports: [Button, Dialog, Notice, Scene, TodoRow, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'dashboard.reminders' | transloco" [open]="open()" (openChange)="$event || shut()">
      <div class="body" data-testid="reminders-window">
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        @if (rows().length) {
          <ul>
            @for (t of rows(); track t.key) {
              <li tabindex="-1" [attr.data-key]="t.key" [attr.data-pillar]="pillarOfTodo(t)" class="whole">
                <app-todo-row
                  [todo]="t"
                  [ends]="t.done === 'reminder'"
                  [busy]="busy() === t.key"
                  [ticked]="ticked() === t.key"
                  [gone]="folding() === t.key"
                  (end)="end(t)"
                  (opened)="opened(t)"
                />
              </li>
            }
          </ul>
        } @else {
          <div class="end" data-pillar="saving">
            <ui-scene name="goalReached" [size]="120" drawn />
            <strong>{{ 'dashboard.allDone' | transloco }}</strong>
          </div>
        }
        @if (undo(); as u) {
          <div class="undo">
            <span>{{ u.said }}</span>
            <button
              uiButton="link"
              type="button"
              [busy]="busy() === u.key"
              [attr.aria-label]="'dashboard.undoItem' | transloco: { text: u.text }"
              (click)="back()"
            >
              {{ 'dashboard.undo' | transloco }}
            </button>
          </div>
        }
      </div>
    </ui-dialog>
  `,
  styles: `
    .body {
      display: flex;
      flex-direction: column;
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
    .end {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 4px 0 12px;
      font-size: var(--type-l);
    }
    .end strong {
      font-weight: 500;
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
  `,
})
export class RemindersWindow {
  /** The reminders of the place, as they are now. */
  readonly due = input.required<DueReminder[]>();
  readonly open = model(false);

  private readonly reminders = inject(Reminders);
  private readonly announcer = inject(Announcer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly pillarOfTodo = pillarOfTodo;
  /** Ended here, kept out until the list comes again without them. */
  private readonly ended = signal<ReadonlySet<string>>(new Set());
  protected readonly rows = computed(() => {
    const day = today();
    return this.due()
      .filter((r) => !this.ended().has(r.key))
      .sort((x, y) => x.day.localeCompare(y.day))
      .map((r) => reminderRow(r, day));
  });
  protected readonly busy = signal('');
  protected readonly error = signal('');
  protected readonly ticked = signal('');
  protected readonly folding = signal('');
  protected readonly undo = signal<{ key: string; text: string; said: string } | null>(null);
  private readonly focus = signal<string | null>(null);

  constructor() {
    afterRenderEffect(() => {
      const at = this.focus();
      this.rows();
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

  protected shut() {
    this.open.set(false);
    this.undo.set(null);
    this.error.set('');
    this.ended.set(new Set());
  }

  /** Leaves for the screen of the reminder; one without an end of its own ends there. */
  protected opened(t: Todo) {
    this.shut();
    if (t.ends) for (const key of t.reminders ?? []) void this.reminders.close(key).catch(() => undefined);
  }

  protected end(t: Todo) {
    if (this.busy()) return;
    return this.run(t.key, async () => {
      this.undo.set(null);
      await this.reminders.close(t.key, false);
      await tickAndFold(t.key, this.ticked, this.folding);
      this.ended.update((s) => new Set([...s, t.key]));
      const said = t.said ?? t.text;
      this.undo.set({ key: t.key, text: t.text, said });
      this.announcer.say(said);
      this.focus.set('undo');
      await this.reminders.load(true);
    });
  }

  protected back() {
    const u = this.undo();
    if (!u || this.busy()) return;
    return this.run(u.key, async () => {
      await this.reminders.reopen(u.key);
      this.undo.set(null);
      this.ended.update((s) => new Set([...s].filter((k) => k !== u.key)));
      this.announcer.say(tr('dashboard.undone', { text: u.text }));
      this.focus.set(u.key);
    });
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
