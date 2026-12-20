import {
  afterEveryRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Announcer } from './announcer';
import { Button } from './button';
import { Icon, type IconName } from './icon';

/**
 * Message tied to a place on the page, optionally with one action such as "Undo". One that answers an action is said
 * by the shared region of `Announcer`; one that was there from the start is plain text. Errors interrupt.
 */
@Component({
  selector: 'ui-notice',
  imports: [Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="mark"><ui-icon [name]="icon()" [size]="22" /></span>
    <div #text><ng-content /></div>
    @if (action(); as a) {
      <button uiButton="secondary" [small]="true" type="button" [busy]="busy()" (click)="act.emit()">
        {{ a }}
      </button>
    }`,
  host: { '[class]': 'kind()', '[attr.role]': 'kind() === "error" ? "alert" : null' },
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--radius-s);
      background: var(--info-soft);
      font-size: var(--type-m);
      line-height: 1.45;
      --mark: var(--info);
    }
    :host(.success) {
      background: var(--ok-soft);
      --mark: var(--ok);
    }
    :host(.warning) {
      background: var(--warn-soft);
      --mark: var(--warn);
    }
    :host(.error) {
      background: var(--err-soft);
      --mark: var(--err);
    }
    /* An empty character gives the icon the baseline of the first line, also beside a button. */
    .mark {
      display: inline-flex;
      align-items: center;
      height: 1lh;
      color: var(--mark);
    }
    .mark::before {
      content: '\\200b';
      width: 0;
    }
    div {
      flex: 1 1 12rem;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    button {
      margin-left: auto;
      align-self: center;
    }
  `,
})
export class Notice {
  readonly kind = input<'info' | 'success' | 'warning' | 'error'>('info');
  /** Label of the button beside the message; none without it. */
  readonly action = input<string>('');
  readonly busy = input(false);
  readonly act = output<void>();
  private readonly text = viewChild.required<ElementRef<HTMLElement>>('text');

  constructor() {
    const announcer = inject(Announcer);
    const answers = announcer.afterAction();
    let said = '';
    afterEveryRender(() => {
      const now = this.text().nativeElement.textContent.trim().replace(/\s+/g, ' ');
      if (!answers || this.kind() === 'error' || now === said) return;
      said = now;
      if (now) announcer.say(now);
    });
  }
  protected readonly icon = computed<IconName>(
    () =>
      ({ info: 'info', success: 'success', warning: 'warning', error: 'warning' })[this.kind()] as IconName,
  );
}
