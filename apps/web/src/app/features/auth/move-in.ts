import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get } from '../../core/api';
import { Auth, type Role } from '../../core/auth';
import { tr } from '../../core/i18n';
import { attempt, type Note, Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Notice, Skeleton, UiInput } from '../../ui';
import { type Point, Points } from './points';

interface Moving {
  role: Role;
  goes: { accounts: number; loans: number; businesses: number };
  alone: boolean;
  stays: { envelopes: number; jars: number; bills: number; rules: number };
}

const LABELS = {
  accounts: 'auth.moving.accounts',
  loans: 'auth.moving.loans',
  businesses: 'auth.moving.businesses',
  envelopes: 'auth.moving.envelopes',
  jars: 'auth.moving.jars',
  bills: 'auth.moving.bills',
  rules: 'auth.moving.rules',
} as const;

/** "konta: 2, kredyty: 1", without what there is none of. */
const counts = (of: Partial<Record<keyof typeof LABELS, number>>) =>
  (Object.keys(LABELS) as (keyof typeof LABELS)[])
    .filter((what) => of[what])
    .map((what) => tr(LABELS[what], { n: of[what]! }))
    .join(', ');

/** An invitation to a home opened by a person who has an account: what goes with them, what does not, and the answer. */
@Component({
  selector: 'app-move-in',
  imports: [
    Actions,
    Button,
    Card,
    Field,
    Form,
    FormsModule,
    Notice,
    Points,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (moving.hasValue()) {
      <ui-card [heading]="'auth.yourData' | transloco">
        <app-points [points]="points()" />
        @if (moving.value()!.alone && left() && auth.canImport()) {
          <a href="/api/account/export" download>{{ 'auth.downloadFirst' | transloco }}</a>
        }
      </ui-card>
      <ui-card>
        <form [uiForm]="form" (submitted)="accept()">
          <p>{{ 'auth.signedInAs' | transloco: { email: auth.user()?.email } }}</p>
          <ui-field [label]="'household.yourPassword' | transloco">
            <input
              uiInput
              type="password"
              name="password"
              autocomplete="current-password"
              required
              [(ngModel)]="password"
            />
          </ui-field>
          <ui-actions class="wide">
            <button uiButton [busy]="form.busy()">{{ 'auth.moveIn' | transloco }}</button>
            <button uiButton="secondary" type="button" (click)="refuse()">
              {{ 'auth.refuse' | transloco }}
            </button>
          </ui-actions>
        </form>
        @if (note(); as n) {
          <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
        }
      </ui-card>
    } @else if (moving.error()) {
      <ui-card>
        <ui-notice kind="error">{{ problem() }}</ui-notice>
        <ui-actions class="wide">
          <a uiButton href="/household">{{ 'auth.yourHome' | transloco }}</a>
          <button uiButton="secondary" type="button" (click)="otherAccount()">
            {{ 'auth.otherAccount' | transloco }}
          </button>
        </ui-actions>
      </ui-card>
    } @else {
      <ui-card><ui-skeleton [lines]="4" /></ui-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    p {
      overflow-wrap: anywhere;
    }
  `,
})
export class MoveIn {
  private readonly api = inject(Api);
  protected readonly auth = inject(Auth);
  readonly token = input.required<string>();
  readonly refused = output();
  protected readonly form = new Submit();
  protected readonly note = signal<Note | null>(null);
  protected readonly password = signal('');
  private readonly address = computed(() => `household/moving/${encodeURIComponent(this.token())}`);
  protected readonly moving = get<Moving>(() => ({ url: this.address() }));
  protected readonly problem = computed(() => errorText(this.moving.error()));
  protected readonly left = computed(() => counts(this.moving.value()!.stays));
  protected readonly points = computed((): Point[] => {
    const { role, goes, alone } = this.moving.value()!;
    const mine = counts(goes);
    const only = role === 'viewer' || role === 'child';
    return [
      ...(mine ? [{ icon: 'hide' as const, text: tr('auth.goesWithYou', { what: mine }) }] : []),
      ...(mine && only ? [{ icon: 'lock' as const, text: tr('auth.roleTooNarrow') }] : []),
      alone
        ? {
            icon: 'home',
            text: this.left() ? tr('auth.homeGoes', { what: this.left() }) : tr('auth.homeGoesEmpty'),
          }
        : { icon: 'home', text: tr('auth.homeStays') },
    ];
  });

  protected async accept() {
    // Everything on the screens belonged to the old home, so the app starts again.
    if (await this.form.run(() => this.api.post(this.address(), { password: this.password() })))
      location.assign('/household');
  }

  protected async refuse() {
    if (await attempt(this.note, () => this.api.delete(this.address()))) this.refused.emit();
  }

  protected async otherAccount() {
    await this.api.post('auth/logout');
    location.reload();
  }
}
