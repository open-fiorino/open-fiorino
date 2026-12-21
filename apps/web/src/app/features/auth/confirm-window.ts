import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { Confirm } from '../../core/confirm';
import { Passkeys } from '../../core/passkeys';
import { Provider } from '../../core/provider';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';
import { PasskeyButton } from './passkey-button';
import { ProviderButton } from './provider-button';

/** The one window that asks for a proof before a sensitive action, with what the account has. */
@Component({
  selector: 'app-confirm-window',
  imports: [
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    PasskeyButton,
    ProviderButton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'auth.confirmYou' | transloco" [open]="open()" (openChange)="$event || close()">
      @if (methods().length) {
        <p>{{ 'auth.confirmWhy' | transloco }}</p>
      }
      @if (methods().includes('passkey')) {
        <app-passkey-button
          [main]="!methods().includes('password')"
          [label]="'auth.passkeyUse' | transloco"
          [work]="withPasskey"
        />
      }
      @if (methods().includes('oidc')) {
        <app-provider-button
          why="confirm"
          [next]="here()"
          [main]="methods().length === 1"
          [label]="'auth.providerConfirm' | transloco: { name: provider.name() }"
        />
      }
      @if (methods().includes('password')) {
        <form [uiForm]="form" (submitted)="withPassword()">
          <ui-field [label]="'common.password' | transloco">
            <input
              uiInput
              type="password"
              name="password"
              autocomplete="current-password"
              required
              [(ngModel)]="password"
            />
          </ui-field>
          <ui-actions>
            <button uiButton [busy]="form.busy()">{{ 'auth.confirmDo' | transloco }}</button>
            <button uiButton="secondary" type="button" (click)="close()">
              {{ 'common.cancel' | transloco }}
            </button>
          </ui-actions>
        </form>
      } @else {
        @if (!methods().length) {
          <p>{{ 'auth.confirmNoWay' | transloco }}</p>
        }
        <ui-actions>
          <button uiButton="secondary" type="button" (click)="close()">
            {{ (methods().length ? 'common.cancel' : 'common.close') | transloco }}
          </button>
        </ui-actions>
      }
    </ui-dialog>
  `,
})
export class ConfirmWindow {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly passkeys = inject(Passkeys);
  protected readonly provider = inject(Provider);
  protected readonly here = () => location.pathname + location.search;
  protected readonly form = new Submit();
  protected readonly password = signal('');
  protected readonly open = computed(() => this.confirm.methods() !== null);
  protected readonly methods = computed(() => this.confirm.methods() ?? []);

  constructor() {
    effect(() => {
      this.open();
      untracked(() => {
        this.password.set('');
        this.form.reset();
      });
    });
  }

  protected readonly withPasskey = async () => {
    await this.passkeys.use('auth/passkeys/confirm');
    this.confirm.answer(true);
  };

  protected async withPassword() {
    const body = { password: this.password() };
    if (await this.form.run(() => this.api.post('auth/confirm', body))) this.confirm.answer(true);
  }

  protected close() {
    this.confirm.answer(false);
  }
}
