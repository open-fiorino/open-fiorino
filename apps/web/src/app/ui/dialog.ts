import {
  ChangeDetectionStrategy,
  Component,
  effect,
  type ElementRef,
  input,
  model,
  viewChild,
} from '@angular/core';
import { Button } from './button';
import { Icon } from './icon';

/**
 * Modal window; `side` makes it a full-height panel at the right edge. On phones always a sheet from the bottom.
 * Content exists only while it is open.
 */
@Component({
  selector: 'ui-dialog',
  imports: [Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #d
      [class.side]="side()"
      (close)="open.set(false)"
      (click)="outside($event)"
      [attr.aria-label]="heading()"
    >
      @if (open()) {
        <div class="panel">
          <header>
            <h2>{{ heading() }}</h2>
            <button uiButton="icon" type="button" aria-label="Zamknij" (click)="d.close()">
              <ui-icon name="close" />
            </button>
          </header>
          <ng-content />
        </div>
      }
    </dialog>
  `,
  styles: `
    dialog {
      width: min(560px, calc(100vw - 32px));
      max-height: calc(100dvh - 48px);
      --dialog-pad: 24px;
      padding: 0;
      overscroll-behavior: contain;
      border: 0;
      border-radius: var(--radius);
      background: var(--card);
      color: var(--text);
      box-shadow: 0 20px 60px rgb(19 22 28 / 0.25);
    }
    dialog.side {
      width: min(480px, 100vw);
      height: 100dvh;
      max-height: 100dvh;
      margin: 0 0 0 auto;
      border-radius: var(--radius) 0 0 var(--radius);
    }
    dialog::backdrop {
      background: rgb(19 22 28 / 0.45);
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 18px;
      padding: 22px var(--dialog-pad) var(--dialog-pad);
    }
    header h2 {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    @media (max-width: 760px) {
      dialog,
      dialog.side {
        --dialog-pad: 16px;
        width: 100%;
        max-width: 100%;
        height: fit-content;
        max-height: calc(100dvh - 48px);
        margin: auto 0 0;
        border-radius: var(--radius) var(--radius) 0 0;
      }
      .panel {
        padding: 16px var(--dialog-pad) var(--dialog-pad);
      }
    }
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly side = input(false);
  readonly open = model(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('d');

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.open() && !el.open) el.showModal();
      else if (!this.open() && el.open) el.close();
    });
  }

  protected outside(e: MouseEvent) {
    const el = this.dialog().nativeElement;
    if (e.target === el) el.close();
  }
}
