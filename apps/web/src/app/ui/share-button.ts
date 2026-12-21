import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Button } from './button';
import { Icon } from './icon';

/** The small share icon on a component; `label` names what it shares, for a screen reader and a tooltip. */
@Component({
  selector: 'ui-share-button',
  imports: [Button, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      uiButton="icon"
      type="button"
      [attr.aria-label]="label()"
      [title]="label()"
      (click)="pressed.emit()"
    >
      <ui-icon name="share" />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class ShareButton {
  readonly label = input.required<string>();
  readonly pressed = output();
}
