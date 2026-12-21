import { booleanAttribute, ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText } from '../../core/api';
import { Cancelled, KnownKey, Passkeys } from '../../core/passkeys';
import { Button, Icon, Notice } from '../../ui';

/**
 * A button that talks to a passkey. Closing the window of the browser is not an error, and where passkeys cannot work
 * there is no button: under another address of the server a sentence with the right one.
 */
@Component({
  selector: 'app-passkey-button',
  imports: [Button, Icon, Notice, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (passkeys.elsewhere(); as address) {
      <p class="meta">
        {{ 'auth.passkeyElsewhere' | transloco }} <a [href]="address">{{ address }}</a>
      </p>
    } @else if (passkeys.supported) {
      <button [uiButton]="main() ? 'primary' : 'secondary'" type="button" [busy]="busy()" (click)="start()">
        <ui-icon name="key" />{{ label() }}
      </button>
      @if (calm()) {
        <p class="meta" role="status">{{ calm() }}</p>
      }
      @if (wrong()) {
        <ui-notice kind="error">{{ wrong() }}</ui-notice>
      }
    } @else if (main()) {
      <p>{{ 'auth.passkeyUnsupported' | transloco }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-wrap: anywhere;
    }
    :host:empty {
      display: none;
    }
  `,
})
export class PasskeyButton {
  protected readonly passkeys = inject(Passkeys);
  readonly label = input.required<string>();
  /** The main thing to do here, or the only way there is. */
  readonly main = input(false, { transform: booleanAttribute });
  /** What to do with the device and with its answer. */
  readonly work = input.required<() => Promise<unknown>>();
  protected readonly busy = signal(false);
  protected readonly calm = signal('');
  protected readonly wrong = signal('');

  protected async start() {
    if (this.busy()) return;
    this.busy.set(true);
    this.calm.set('');
    this.wrong.set('');
    try {
      await this.work()();
    } catch (e) {
      if (e instanceof Cancelled) this.calm.set(e.message);
      else this.wrong.set(e instanceof KnownKey ? e.message : errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
