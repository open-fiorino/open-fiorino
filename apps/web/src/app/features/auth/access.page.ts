import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Check, DayPipe, Empty, Field, Form, Icon, Skeleton, UiInput } from '../../ui';
import { FirstWay } from './first-way';
import { NoWayHere } from './no-way-here';
import { Outside } from './outside';

interface Link {
  email: string;
  twoFactor: boolean;
  /** The account never had a way to sign in. */
  isNew: boolean;
  passkeys: { id: number; name: string; createdAt: string }[];
}

/** The page behind a one-time link from the administrator of the server: a passkey or a password, and the person is in. */
@Component({
  selector: 'app-access-page',
  imports: [
    Actions,
    Button,
    Card,
    Check,
    DayPipe,
    Empty,
    Field,
    Form,
    FormsModule,
    Icon,
    NoWayHere,
    Outside,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-outside [heading]="heading()">
      <ui-card>
        @if (link.hasValue()) {
          @let l = link.value()!;
          <p>{{ 'auth.accessFor' | transloco: { email: l.email } }}</p>
          @if (way.none()) {
            <app-no-way-here />
          } @else {
            <form [uiForm]="form" (submitted)="submit()">
              @if (way.withPassword()) {
                <ui-field [label]="'auth.newPassword' | transloco" [hint]="'auth.passwordHint' | transloco">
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
              } @else {
                <p class="meta">{{ 'auth.passkeyInstead' | transloco }}</p>
              }
              @if (l.twoFactor) {
                <ui-field [label]="'auth.code' | transloco" [hint]="'auth.codeHint' | transloco">
                  <input
                    uiInput
                    name="code"
                    autocomplete="one-time-code"
                    required
                    maxlength="20"
                    [(ngModel)]="code"
                  />
                </ui-field>
              }
              @if (l.passkeys.length) {
                <fieldset>
                  <legend>{{ 'auth.lostKeys' | transloco }}</legend>
                  @for (k of l.passkeys; track k.id) {
                    <ui-check
                      [label]="'auth.lostKey' | transloco: { name: k.name, day: k.createdAt | day }"
                      [checked]="lost().includes(k.id)"
                      (checkedChange)="mark(k.id, $event)"
                    />
                  }
                </fieldset>
              }
              <ui-actions class="wide"
                ><button uiButton [busy]="form.busy()">
                  @if (way.withKey()) {
                    <ui-icon name="key" />
                  }
                  {{ (way.withKey() ? 'auth.addAndEnter' : 'auth.saveAndEnter') | transloco }}
                </button>
                @if (way.both()) {
                  <button uiButton="secondary" type="button" (click)="way.swap()">
                    {{ (way.withKey() ? 'auth.usePassword' : 'auth.passkeyUse') | transloco }}
                  </button>
                }
              </ui-actions>
            </form>
          }
          @if (!l.isNew) {
            <p class="meta">{{ 'auth.accessEndsOthers' | transloco }}</p>
          }
        } @else if (link.error()) {
          <ui-empty
            scene="inviteExpired"
            [heading]="'auth.linkExpired' | transloco"
            [text]="'auth.accessExpiredText' | transloco"
          />
          <a class="meta" href="/sign-in">{{ 'app.signIn' | transloco }}</a>
        } @else {
          <ui-skeleton [lines]="4" />
        }
      </ui-card>
    </app-outside>
  `,
  styles: `
    p {
      overflow-wrap: anywhere;
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 8px;
      font-weight: 500;
    }
    a.meta {
      text-align: center;
    }
  `,
})
export class AccessPage {
  private readonly router = inject(Router);
  readonly token = input.required<string>();
  protected readonly form = new Submit();
  protected readonly way = new FirstWay();
  protected readonly link = get<Link>(() => ({
    url: `auth/access/${encodeURIComponent(this.token())}`,
  }));
  protected readonly heading = computed(() =>
    this.way.withKey()
      ? tr('auth.addPasskey')
      : this.link.hasValue() && this.link.value()!.isNew
        ? tr('auth.setPassword')
        : tr('auth.setNewPassword'),
  );
  protected readonly code = signal('');

  protected readonly lost = signal<number[]>([]);

  protected mark(id: number, lost: boolean) {
    this.lost.update((ids) => (lost ? [...ids, id] : ids.filter((i) => i !== id)));
  }

  protected async submit() {
    const { isNew } = this.link.value()!;
    const door = {
      kind: 'access' as const,
      token: this.token(),
      code: this.code() || undefined,
      remove: this.lost().length ? this.lost() : undefined,
    };
    if (await this.way.comeIn(this.form, door, isNew))
      await this.router.navigateByUrl(isNew ? '/start' : '/');
  }
}
