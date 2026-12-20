import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';
import { tr } from '../core/i18n';
import { Button } from './button';
import { Icon } from './icon';

/** An address to hand over: shown whole, with a button that copies it. */
@Component({
  selector: 'ui-link-box',
  imports: [Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pre tabindex="0">{{ link() }}</pre>
    <button uiButton="secondary" [small]="true" type="button" (click)="copy()">
      <ui-icon name="copy" />{{ copied() ? done : label }}
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 10px;
    }
    pre {
      width: 100%;
      margin: 0;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius-s);
      background: var(--card);
      font-size: var(--type-s);
      white-space: pre-wrap;
      word-break: break-all;
    }
  `,
})
export class LinkBox {
  readonly link = input.required<string>();
  protected readonly label = tr('ui.copyLink');
  protected readonly done = tr('ui.copied');
  protected readonly copied = linkedSignal<string, boolean>({ source: this.link, computation: () => false });

  protected async copy() {
    await navigator.clipboard.writeText(this.link());
    this.copied.set(true);
  }
}
