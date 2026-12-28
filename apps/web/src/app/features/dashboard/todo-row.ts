import { ChangeDetectionStrategy, Component, input, output, type WritableSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button, DayLeaf, Envelope, Icon, Tick } from '../../ui';
import type { Todo } from './model';

/** How long the tick shows before the row folds, and how long it folds, in milliseconds. */
const TICKED = 750;
const FOLDS = 300;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The tick on the drawing of an ended row, then its fold; neither when motion is reduced. */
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

/** One thing to do: its drawing, one or two lines and one button. */
@Component({
  selector: 'app-todo-row',
  imports: [Button, DayLeaf, Envelope, Icon, RouterLink, Tick, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.gone]': 'gone()' },
  template: `
    @let t = todo();
    <div class="fold">
      <div class="row">
        <span class="mark" aria-hidden="true">
          @if (t.tile) {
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
          @if (ticked()) {
            <ui-tick data-testid="tick" />
          }
        </span>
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
