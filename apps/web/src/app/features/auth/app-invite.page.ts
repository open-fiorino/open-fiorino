import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import type { Door } from '../../core/auth';
import { tr } from '../../core/i18n';
import { Card, Empty, Skeleton } from '../../ui';
import { PersonCard } from '../badges/person-card';
import { IN_INVITATION, type PublicProfile } from '../badges/public-model';
import { NewPerson } from './new-person';
import { Outside } from './outside';
import { type Point, Points } from './points';

/** The page behind an invitation to the app: an account with a home of its own, apart from the one who invites. */
@Component({
  selector: 'app-app-invite-page',
  imports: [Card, Empty, NewPerson, Outside, PersonCard, Points, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-outside [heading]="heading()">
      @if (from.hasValue()) {
        <ui-card><app-person-card [profile]="from.value()!" [limit]="limit" /></ui-card>
        <ui-card><app-points [points]="points()" /></ui-card>
        <ui-card>
          <app-new-person
            [button]="'auth.createAccount' | transloco"
            [door]="door"
            [entrance]="{ kind: 'register', invite: token() }"
            (entered)="router.navigateByUrl('/start')"
          />
        </ui-card>
        <p class="meta">{{ 'auth.strangerInvites' | transloco }}</p>
      } @else if (from.error()) {
        <ui-card>
          <ui-empty
            scene="inviteExpired"
            [heading]="'auth.linkExpired' | transloco"
            [text]="'auth.appLinkExpiredText' | transloco"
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
export class AppInvitePage {
  protected readonly router = inject(Router);
  readonly token = input.required<string>();
  protected readonly limit = IN_INVITATION;
  protected readonly from = get<PublicProfile>(() => ({
    url: `public/app-invites/${encodeURIComponent(this.token())}`,
  }));
  private readonly by = computed(() => (this.from.hasValue() ? this.from.value()!.name : ''));
  protected readonly heading = computed(() =>
    this.by() ? tr('auth.invitesApp', { name: this.by() }) : tr('app.invite'),
  );
  protected readonly points = computed((): Point[] => [
    { icon: 'hide', text: tr('auth.apart', { name: this.by() }) },
    { icon: 'lock', text: tr('auth.noBankPassword') },
    { icon: 'badge', text: tr('auth.startCrest') },
  ]);
  protected readonly door = (who: { name: string; email: string }): Door => ({
    kind: 'register',
    ...who,
    invite: this.token(),
  });
}
