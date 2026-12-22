import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { Reminders } from '../../core/reminders';
import { featuresOf } from '../../shell/nav';
import { Button, Card, Icon, Notice } from '../../ui';
import { type Dashboard, type Todo, todos } from './model';

const SHOWN = 3;

/** Things to do in one list: three of them, the rest on demand. Reminders are put off or closed behind the dots. */
@Component({
  selector: 'app-todo-card',
  imports: [Button, Card, Icon, Notice, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'dashboard.toDo' | transloco" data-testid="todo">
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (list().length) {
        <ul class="rows">
          @for (t of shown(); track t.key) {
            <li [class.whole]="opens(t)">
              <span class="text">
                <strong>{{ t.text }}</strong>
                @if (t.note) {
                  <span class="meta">{{ t.note }}</span>
                }
              </span>
              @if (t.done && canWrite()) {
                <button
                  class="open"
                  uiButton="secondary"
                  [small]="true"
                  type="button"
                  [busy]="busy() === t.key"
                  (click)="mark(t.done)"
                >
                  {{ 'common.saved' | transloco }}
                </button>
              } @else if (t.link) {
                <a
                  class="open"
                  uiButton="secondary"
                  [small]="true"
                  [routerLink]="t.link"
                  [queryParams]="t.query"
                  >{{ t.action }}</a
                >
              }
              @if (t.reminders) {
                <button
                  class="dots"
                  type="button"
                  [attr.aria-expanded]="open() === t.key"
                  [attr.aria-label]="'dashboard.moreOf' | transloco: { text: t.text }"
                  (click)="open.set(open() === t.key ? '' : t.key)"
                >
                  <ui-icon name="more" [size]="20" />
                </button>
                @if (open() === t.key) {
                  <span class="later">
                    <button
                      uiButton="link"
                      [small]="true"
                      type="button"
                      [busy]="busy() === t.key"
                      [attr.aria-label]="'dashboard.snoozeItem' | transloco: { text: t.text }"
                      (click)="act(t, 'snooze')"
                    >
                      {{ 'dashboard.snooze' | transloco }}
                    </button>
                    <button
                      uiButton="link"
                      [small]="true"
                      type="button"
                      [busy]="busy() === t.key"
                      [attr.aria-label]="'dashboard.closeItem' | transloco: { text: t.text }"
                      (click)="act(t, 'close')"
                    >
                      {{ 'dashboard.close' | transloco }}
                    </button>
                  </span>
                }
              }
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
        <p class="meta">{{ 'dashboard.allDone' | transloco }}</p>
      }
    </ui-card>
  `,
  styles: `
    ui-card {
      gap: 8px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
      min-height: 44px;
      padding: 9px 0;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    .text {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }
    .text strong {
      font-weight: 500;
    }
    .dots {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      margin-right: -12px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
    }
    .dots:hover {
      background: var(--sunk);
    }
    .later {
      display: flex;
      flex-basis: 100%;
      gap: 20px;
    }
    .all {
      align-self: flex-start;
    }
  `,
})
export class TodoCard {
  readonly data = input.required<Dashboard>();
  /** A step was marked as done, so the numbers changed. */
  readonly changed = output();
  protected readonly canWrite = inject(Auth).canWrite;
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  private readonly reminders = inject(Reminders);
  protected readonly limit = SHOWN;
  protected readonly list = computed(() =>
    todos(this.data(), this.reminders.state()?.due ?? [], this.canWrite()).filter(
      (t) => !t.link || featuresOf(t.link).every((f) => this.features.on(f)),
    ),
  );
  protected readonly all = signal(false);
  protected readonly shown = computed(() => (this.all() ? this.list() : this.list().slice(0, SHOWN)));
  protected readonly open = signal('');
  protected readonly busy = signal('');
  protected readonly error = signal('');

  protected opens(t: Todo): boolean {
    return (!!t.done && this.canWrite()) || !!t.link;
  }

  protected act(t: Todo, what: 'snooze' | 'close') {
    return this.run(t.key, async () => {
      for (const key of t.reminders ?? []) await this.reminders[what](key);
      if (this.open() === t.key) this.open.set('');
    });
  }

  /** Ticks off a step of "Pay yourself first" or of the 52 weeks. */
  protected mark(kind: 'payFirst' | 'week52') {
    const m = this.data().methods;
    return this.run(kind, async () => {
      if (kind === 'payFirst')
        await this.api.post('savings/pay-first', { month: m.payFirst!.month, done: true });
      else await this.api.post('savings/week52', { week: m.week52!.week, done: true });
      this.changed.emit();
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
