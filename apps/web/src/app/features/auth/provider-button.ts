import { booleanAttribute, ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { errorText } from '../../core/api';
import { Provider } from '../../core/provider';
import { Button, Icon, Notice } from '../../ui';

/** A button that goes to the page of the provider and back here. */
@Component({
  selector: 'app-provider-button',
  imports: [Button, Icon, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button [uiButton]="main() ? 'primary' : 'secondary'" type="button" [busy]="busy()" (click)="go()">
      <ui-icon name="person" />{{ label() }}
    </button>
    @if (wrong()) {
      <ui-notice kind="error">{{ wrong() }}</ui-notice>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-wrap: anywhere;
    }
  `,
})
export class ProviderButton {
  private readonly provider = inject(Provider);
  readonly label = input.required<string>();
  readonly why = input.required<'sign-in' | 'connect' | 'confirm'>();
  readonly next = input.required<string>();
  /** The main thing to do here, or the only way there is. */
  readonly main = input(false, { transform: booleanAttribute });
  protected readonly busy = signal(false);
  protected readonly wrong = signal('');

  protected async go() {
    if (this.busy()) return;
    this.busy.set(true);
    this.wrong.set('');
    try {
      await this.provider.go(this.why(), this.next());
    } catch (e) {
      this.wrong.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
