import { ChangeDetectionStrategy, Component, input, output, type WritableSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button, Icon, type IconName, Tick } from '../../ui';
import type { Todo } from './model';

/** How long the tick shows before the row folds, and how long it folds, in milliseconds. */
const TICKED = 750;
const FOLDS = 300;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The tick on the icon of an ended row, then its fold; neither when motion is reduced. */
export async function tickAndFold(
  key: string,
  ticked: WritableSignal<string>,
  folding: WritableSignal<string>,
) {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    ticked.set(key);
    await wait(TICKED);
    folding.set(key);
    await wait(FOLDS);
  }
  ticked.set('');
  folding.set('');
}

/** The icon of a thing to do, or of a good thing, in the accent of its pillar; a tick over it once it is ended. */
@Component({
  selector: 'app-todo-mark',
  imports: [Icon, Tick],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[attr.data-icon]': 'icon()' },
  template: `<ui-icon [name]="icon()" [size]="28" />
    @if (ticked()) {
      <ui-tick data-testid="tick" />
    }`,
  styles: `
    :host {
      position: relative;
      display: grid;
      flex: none;
      place-items: center;
      width: 32px;
      height: 44px;
      color: var(--accent);
    }
    ui-tick {
      position: absolute;
      inset: 0;
      background: var(--card);
    }
  `,
})
export class TodoMark {
  readonly icon = input.required<IconName>();
  readonly ticked = input(false);
}

/** One thing to do: its icon, one or two lines and one button. */
@Component({
  selector: 'app-todo-row',
  imports: [Button, RouterLink, TodoMark, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.gone]': 'gone()' },
  template: `
    @let t = todo();
    <div class="fold">
      <div class="row">
        <app-todo-mark [icon]="t.icon" [ticked]="ticked()" />
        <span class="text">
          <strong [title]="t.text">{{ t.text }}</strong>
          @if (t.note) {
            <span class="meta num" [class.bad]="t.bad" [title]="t.note">{{ t.note }}</span>
          }
        </span>
        @if (ends()) {
          <button
            class="open"
            uiButton="secondary"
            type="button"
            [busy]="busy()"
            [attr.aria-label]="'dashboard.actionOf' | transloco: { action: t.action, text: t.text }"
            (click)="end.emit()"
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
            (click)="opened.emit()"
            >{{ t.action }}</a
          >
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-rows: 1fr;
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
    @media (prefers-reduced-motion: no-preference) {
      :host(.gone) {
        grid-template-rows: 0fr;
        opacity: 0;
        transition:
          grid-template-rows 0.3s ease,
          opacity 0.25s;
      }
    }
  `,
})
export class TodoRow {
  readonly todo = input.required<Todo>();
  /** Ended here by its button, else its button leads to the screen it is about. */
  readonly ends = input(false);
  readonly busy = input(false);
  readonly ticked = input(false);
  readonly gone = input(false);
  readonly end = output();
  readonly opened = output();
}
