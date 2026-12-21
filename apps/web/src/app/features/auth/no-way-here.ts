import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Passkeys } from '../../core/passkeys';

/** Why there is no passkey button: another address of the server, or a browser that cannot. */
@Component({
  selector: 'app-no-way-here',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (passkeys.elsewhere(); as address) {
      <p class="meta">
        {{ 'auth.passkeyElsewhere' | transloco }} <a [href]="address">{{ address }}</a>
      </p>
    } @else {
      <p>{{ 'auth.passkeyUnsupported' | transloco }}</p>
    }
  `,
  styles: `
    :host {
      overflow-wrap: anywhere;
    }
  `,
})
export class NoWayHere {
  protected readonly passkeys = inject(Passkeys);
}
