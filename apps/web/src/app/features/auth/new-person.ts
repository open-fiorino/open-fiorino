import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import type { Door, Entrance } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Field, Form, Icon, Notice, Skeleton, UiInput } from '../../ui';
import { FirstWay } from './first-way';
import { NoWayHere } from './no-way-here';

/** The form of a new account. `invited`: the invitation has the address; otherwise the person gives their own. */
@Component({
  selector: 'app-new-person',
  imports: [
    Actions,
    Button,
    Field,
    Form,
    FormsModule,
    Icon,
    NoWayHere,
    Notice,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (way.problem(); as said) {
      <ui-notice [kind]="way.cancelled ? 'info' : 'error'">{{ said }}</ui-notice>
    }
    @if (way.late()) {
      <ui-notice kind="error">{{ 'auth.providerLate' | transloco }}</ui-notice>
    }
    @if (way.waiting()) {
      <ui-skeleton [lines]="4" />
    } @else if (way.none()) {
      <app-no-way-here />
    } @else {
      <form [uiForm]="form" (submitted)="submit()">
        @if (way.typed()) {
          <ui-field [label]="'auth.firstName' | transloco"
            ><input uiInput name="name" autocomplete="given-name" required maxlength="60" [(ngModel)]="name"
          /></ui-field>
          @if (!invited()) {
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
          @if (way.withPassword()) {
            <ui-field [label]="'common.password' | transloco" [hint]="'auth.passwordHint' | transloco">
              <input
                uiInput
                type="password"
                name="password"
                autocomplete="new-password"
                required
                minlength="12"
                [(ngModel)]="way.password"
              />
            </ui-field>
          } @else if (way.newcomer(); as who) {
            <p class="meta">
              {{ 'auth.providerInstead' | transloco: { name: way.provider.name(), shown: who.shown } }}
            </p>
          } @else {
            <p class="meta">{{ 'auth.passkeyInstead' | transloco }}</p>
          }
        }
        <ui-actions class="wide">
          @if (way.typed()) {
            <button uiButton [busy]="form.busy()">
              @if (way.withKey()) {
                <ui-icon name="key" />
              }
              {{ button() }}
            </button>
          }
          @if (way.both()) {
            <button uiButton="secondary" type="button" (click)="way.swap()">
              {{ (way.withKey() ? 'auth.usePassword' : 'auth.passkeyUse') | transloco }}
            </button>
          }
          @if (way.viaProvider()) {
            <button
              [uiButton]="way.typed() ? 'secondary' : 'primary'"
              type="button"
              [busy]="form.busy()"
              (click)="way.leave(form, entrance())"
            >
              <ui-icon name="person" />{{ 'auth.providerNew' | transloco: { name: way.provider.name() } }}
            </button>
          }
        </ui-actions>
      </form>
    }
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
  protected readonly way = new FirstWay();
  protected readonly form = new Submit();
  readonly button = input.required<string>();
  readonly invited = input(false, { transform: booleanAttribute });
  /** Where the person comes in, with what they typed. */
  readonly door = input.required<(who: { name: string; email: string }) => Door>();
  /** The same before the person says who they are. */
  readonly entrance = input.required<Entrance>();
  readonly entered = output();
  protected readonly name = linkedSignal(() => this.way.newcomer()?.name ?? '');
  protected readonly email = linkedSignal(() => this.way.newcomer()?.email ?? '');

  protected async submit() {
    const door = this.door()({ name: this.name().trim(), email: this.email().trim() });
    if (await this.way.comeIn(this.form, door)) this.entered.emit();
  }
}
