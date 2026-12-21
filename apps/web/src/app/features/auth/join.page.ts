import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { Auth, type Role } from '../../core/auth';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Card, Empty, Skeleton } from '../../ui';
import { PersonCard } from '../badges/person-card';
import { IN_INVITATION, type PublicProfile } from '../badges/public-model';
import { ROLE_FOR_YOU } from '../household/model';
import { MoveIn } from './move-in';
import { NewPerson } from './new-person';
import { Outside } from './outside';
import { type Point, Points } from './points';

interface Invitation {
  email: string;
  role: Role;
}

/** The page behind an invitation to a home: who invites, what the person will see and do there, and the form. */
@Component({
  selector: 'app-join-page',
  imports: [Card, Empty, MoveIn, NewPerson, Outside, PersonCard, Points, RouterLink, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-outside [heading]="heading()">
      @if (refused()) {
        <ui-card>
          <p>{{ 'auth.refused' | transloco }}</p>
          <a class="meta" routerLink="/">{{ 'auth.yourHome' | transloco }}</a>
        </ui-card>
      } @else if (shown() && known() && !from.isLoading()) {
        @if (from.hasValue()) {
          <ui-card><app-person-card [profile]="from.value()!" [limit]="limit" /></ui-card>
        }
        <ui-card [heading]="'auth.afterJoining' | transloco">
          <app-points [points]="points()" />
        </ui-card>
        @if (signedIn()) {
          <app-move-in [token]="token()" (refused)="refused.set(true)" />
        } @else {
          <ui-card>
            <app-new-person
              [form]="form"
              [button]="'auth.joinHome' | transloco"
              invited
              [(name)]="name"
              [(password)]="password"
              (sent)="submit()"
            />
            <a class="meta" routerLink="/sign-in" [queryParams]="{ next: '/invite/' + token() }">{{
              'auth.alreadyHaveAccount' | transloco
            }}</a>
          </ui-card>
        }
        <p class="meta">{{ 'auth.strangerInvites' | transloco }}</p>
      } @else if (invitation.error()) {
        <ui-card>
          <ui-empty
            scene="inviteExpired"
            [heading]="'auth.linkExpired' | transloco"
            [text]="'auth.linkExpiredText' | transloco"
          />
          <a class="meta" href="/sign-in">{{ 'auth.alreadyHaveAccount' | transloco }}</a>
        </ui-card>
      } @else {
        <ui-card><ui-skeleton [lines]="4" /></ui-card>
      }
    </app-outside>
  `,
  styles: `
    .meta {
      text-align: center;
    }
  `,
})
export class JoinPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly token = input.required<string>();
  protected readonly form = new Submit();
  protected readonly limit = IN_INVITATION;
  protected readonly invitation = get<Invitation>(() => ({
    url: `auth/invite/${encodeURIComponent(this.token())}`,
  }));
  /** Missing when the person who invited has no account any more; the invitation works without it. */
  protected readonly from = get<PublicProfile>(() => ({
    url: `public/home-invites/${encodeURIComponent(this.token())}`,
  }));
  protected readonly shown = computed(() =>
    this.invitation.hasValue() ? this.invitation.value() : undefined,
  );
  protected readonly heading = computed(() => {
    const i = this.shown();
    if (!i) return tr('app.invite');
    return this.from.hasValue()
      ? tr('auth.invitesHome', { name: this.from.value()!.name })
      : tr('auth.joinHousehold');
  });
  protected readonly points = computed((): Point[] => {
    const i = this.shown()!;
    return [
      ...(i.role === 'child' ? [] : [{ icon: 'loans' as const, text: tr('auth.seesShared') }]),
      { icon: 'person', text: ROLE_FOR_YOU[i.role] },
      ...(this.signedIn()
        ? []
        : [{ icon: 'mail' as const, text: tr('auth.signsInWith', { email: i.email }) }]),
      { icon: 'badge', text: tr('auth.ownCrest') },
    ];
  });
  /** Whether it is known yet if somebody is signed in, and if so. */
  protected readonly known = signal(false);
  protected readonly signedIn = computed(() => !!this.auth.user());
  protected readonly refused = signal(false);
  protected readonly name = signal('');
  protected readonly password = signal('');

  constructor() {
    void this.auth.check().finally(() => this.known.set(true));
  }

  protected async submit() {
    const ok = await this.form.run(() =>
      this.auth.join({ token: this.token(), name: this.name().trim(), password: this.password() }),
    );
    if (ok) await this.router.navigateByUrl('/');
  }
}
