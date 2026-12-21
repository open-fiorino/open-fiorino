import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button } from './button';
import { Dialog } from './dialog';
import { Icon } from './icon';
import { Scene, type SceneName } from './scene';

/**
 * What a person needs to know once: a quiet button that opens a window with a small picture and the steps. The screen
 * itself keeps only what is needed every time. More than steps goes inside the element.
 */
@Component({
  selector: 'ui-how-to',
  imports: [TranslocoPipe, Button, Dialog, Icon, Scene],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (trigger()) {
      <button uiButton="link" type="button" aria-haspopup="dialog" (click)="open.set(true)">
        <ui-icon name="help" [size]="18" />{{ 'ui.howTo' | transloco
        }}<span class="visually-hidden">: {{ heading() }}</span>
      </button>
    }
    <ui-dialog [heading]="heading()" [(open)]="open">
      <ui-scene [name]="scene()" [size]="112" />
      @if (steps().length) {
        <ol>
          @for (step of steps(); track step) {
            <li>
              <span>{{ step }}</span>
            </li>
          }
        </ol>
      }
      <ng-content />
    </ui-dialog>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    /* Beside a title the text sets the height of the line. */
    :host([uiCardActions]) button {
      margin-block: -9px;
    }
    @media (pointer: coarse) {
      :host([uiCardActions]) button {
        margin-block: -13px;
      }
    }
    ui-scene {
      margin: 0 auto;
    }
    ol {
      display: flex;
      flex-direction: column;
      gap: 14px;
      margin: 0;
      padding: 0;
      list-style: none;
      counter-reset: step;
    }
    li {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr);
      gap: 12px;
      counter-increment: step;
      overflow-wrap: anywhere;
    }
    li::before {
      content: counter(step);
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--accent-soft);
      color: var(--accent);
      font-size: var(--type-m);
      font-weight: 500;
    }
    li span {
      padding-top: 2px;
    }
  `,
})
export class HowTo {
  readonly heading = input.required<string>();
  readonly scene = input.required<SceneName>();
  readonly steps = input<string[]>([]);
  /** False: something else opens it, such as an action of the header. */
  readonly trigger = input(true);
  readonly open = signal(false);
}
