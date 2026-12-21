import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { Button } from './button';
import { Icon } from './icon';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'ui-file-drop',
  imports: [TranslocoPipe, Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="mark"><ui-icon name="file" [size]="30" /></span>
    <div>
      <h3>{{ touch ? ('ui.haveFile' | transloco) : heading() }}</h3>
      <p class="meta">{{ hint() }}</p>
    </div>
    <button uiButton type="button" [disabled]="busy()" (click)="pick.click()">
      {{ busy() ? ('ui.uploading' | transloco) : ('ui.pickFile' | transloco) }}
    </button>
    <input
      #pick
      type="file"
      hidden
      [multiple]="multiple()"
      [accept]="accept()"
      (change)="take(pick.files); pick.value = ''"
    />
  `,
  host: {
    '[class.over]': 'over()',
    '(dragover)': '$event.preventDefault(); over.set(true)',
    '(dragleave)': 'over.set(false)',
    '(drop)': 'drop($event)',
  },
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 16px;
      padding: 20px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--bg);
    }
    :host(.over) {
      border-color: var(--focus);
      box-shadow: 0 0 0 1px var(--focus);
    }
    .mark {
      display: inline-flex;
      padding: 12px;
      border-radius: var(--radius);
      background: var(--accent-soft);
      color: var(--accent);
    }
    div {
      flex: 1 1 220px;
    }
  `,
})
export class FileDrop {
  readonly heading = input.required<string>();
  readonly hint = input('');
  readonly accept = input('');
  readonly multiple = input(false);
  readonly busy = input(false);
  readonly files = output<File[]>();
  /** A finger has nothing to drop: only the button is offered. */
  protected readonly touch = matchMedia('(pointer: coarse)').matches;
  protected readonly over = signal(false);

  protected take(list: FileList | null | undefined) {
    if (list?.length && !this.busy()) this.files.emit(this.multiple() ? [...list] : [list[0]]);
  }

  protected drop(e: DragEvent) {
    e.preventDefault();
    this.over.set(false);
    this.take(e.dataTransfer?.files);
  }
}
