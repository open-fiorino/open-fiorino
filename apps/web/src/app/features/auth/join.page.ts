import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { get } from '../../core/api';
import { Auth, type Role } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Empty, Field, Form, Skeleton, UiInput } from '../../ui';
import { ROLE_CAN, ROLE_NAMES } from '../household/model';
import { TranslocoPipe } from '@jsverse/transloco';

interface Invitation {
  household: string;
  email: string;
  role: Role;
}

/** The page behind an invitation link: the invited person picks a name and a password and is in. */
@Component({
  selector: 'app-join-page',
  imports: [TranslocoPipe, Actions, Button, Card, Empty, Field, Form, FormsModule, Skeleton, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <div class="brand">
        <img src="favicon.svg" width="40" height="40" alt="" /><span>{{ 'common.brand' | transloco }}</span>
      </div>
      <ui-card>
        @if (shown(); as i) {
          <h1>{{ 'auth.joinHousehold' | transloco: { household: i.household } }}</h1>
          <p class="meta">
            {{
              'auth.inviteRole'
                | transloco
                  : {
                      roleNames: roleNames[i.role],
                      pl: roleCan[i.role].toLocaleLowerCase('pl'),
                      email: i.email,
                    }
            }}
          </p>
          <form [uiForm]="form" (submitted)="submit()">
            <ui-field [label]="'auth.firstName' | transloco"
              ><input
                uiInput
                name="name"
                autocomplete="given-name"
                required
                maxlength="60"
                [(ngModel)]="name"
            /></ui-field>
            <input type="email" name="email" autocomplete="username" [value]="i.email" hidden />
            <ui-field [label]="'common.password' | transloco" [hint]="'auth.passwordHint' | transloco">
              <input
                uiInput
                type="password"
                name="password"
                autocomplete="new-password"
                required
                minlength="8"
                [(ngModel)]="password"
              />
            </ui-field>
            <ui-actions class="wide"
              ><button uiButton [busy]="form.busy()">{{ 'auth.join' | transloco }}</button></ui-actions
            >
          </form>
        } @else if (invitation.error()) {
          <ui-empty
            icon="warning"
            [heading]="'auth.linkExpired' | transloco"
            [text]="'auth.linkExpiredText' | transloco"
          />
          <a class="meta" href="/sign-in">{{ 'auth.alreadyHaveAccount' | transloco }}</a>
        } @else {
          <ui-skeleton [lines]="4" />
        }
      </ui-card>
    </main>
  `,
  styles: `
    main {
      display: flex;
      flex-direction: column;
      gap: 24px;
      width: min(440px, 100%);
      min-height: 100dvh;
      margin: 0 auto;
      padding: clamp(24px, 10vh, 96px) 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: var(--type-2xl);
      font-weight: 500;
    }
    h1 {
      overflow-wrap: anywhere;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin-top: 4px;
    }
  `,
})
export class JoinPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly token = input.required<string>();
  protected readonly form = new Submit();
  protected readonly roleNames = ROLE_NAMES;
  protected readonly roleCan = ROLE_CAN;
  protected readonly invitation = get<Invitation>(() => ({
    url: `auth/invite/${encodeURIComponent(this.token())}`,
  }));
  protected readonly shown = computed(() =>
    this.invitation.hasValue() ? this.invitation.value() : undefined,
  );
  protected readonly name = signal('');
  protected readonly password = signal('');

  protected async submit() {
    const ok = await this.form.run(() =>
      this.auth.join({ token: this.token(), name: this.name().trim(), password: this.password() }),
    );
    if (ok) await this.router.navigateByUrl('/');
  }
}
