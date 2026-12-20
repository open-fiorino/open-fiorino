import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import type { Submit } from '../../core/submit';
import { Actions, Button, Field, Form, UiInput } from '../../ui';

/** The form behind an invitation. `email` is set when the invitation names it; otherwise the person gives their own. */
@Component({
  selector: 'app-new-person',
  imports: [Actions, Button, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form()" (submitted)="sent.emit()">
      <ui-field [label]="'auth.firstName' | transloco"
        ><input uiInput name="name" autocomplete="given-name" required maxlength="60" [(ngModel)]="name"
      /></ui-field>
      @if (invited(); as address) {
        <input type="email" name="email" autocomplete="username" [value]="address" hidden />
      } @else {
        <ui-field [label]="'common.email' | transloco">
          <input
            uiInput
            type="email"
            name="email"
            autocomplete="username"
            required
            maxlength="200"
            [(ngModel)]="email"
          />
        </ui-field>
      }
      <ui-field [label]="'common.password' | transloco" [hint]="'auth.passwordHint' | transloco">
        <input
          uiInput
          type="password"
          name="password"
          autocomplete="new-password"
          required
          minlength="12"
          [(ngModel)]="password"
        />
      </ui-field>
      <ui-actions class="wide"
        ><button uiButton [busy]="form().busy()">{{ button() }}</button></ui-actions
      >
    </form>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
  `,
})
export class NewPerson {
  readonly form = input.required<Submit>();
  readonly sent = output();
  readonly button = input.required<string>();
  readonly invited = input('');
  readonly name = model('');
  readonly email = model('');
  readonly password = model('');
}
