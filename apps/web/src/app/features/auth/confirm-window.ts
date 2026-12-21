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
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';

/** The one window that asks for a proof before a sensitive action, with what the account has. */
@Component({
  selector: 'app-confirm-window',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'auth.confirmYou' | transloco" [open]="open()" (openChange)="$event || close()">
      @if (methods().includes('password')) {
        <form [uiForm]="form" (submitted)="withPassword()">
          <p>{{ 'auth.confirmWhy' | transloco }}</p>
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
        <p>{{ 'auth.confirmNoWay' | transloco }}</p>
        <ui-actions>
          <button uiButton="secondary" type="button" (click)="close()">
            {{ 'common.close' | transloco }}
          </button>
        </ui-actions>
      }
    </ui-dialog>
  `,
})
export class ConfirmWindow {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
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

  protected async withPassword() {
    const body = { password: this.password() };
    if (await this.form.run(() => this.api.post('auth/confirm', body))) this.confirm.answer(true);
  }

  protected close() {
    this.confirm.answer(false);
  }
}
