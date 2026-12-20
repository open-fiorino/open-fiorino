import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Card, Empty, Skeleton } from '../../ui';
import { Outside } from '../auth/outside';
import { PersonCard } from './person-card';
import type { PublicProfile } from './public-model';
import { StreakList } from './streak-list';

/** The public profile behind a link: only what the person chose to show. */
@Component({
  selector: 'app-public-page',
  imports: [Card, Empty, Outside, PersonCard, Skeleton, StreakList, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-outside [heading]="heading()" [kicker]="'badges.profile' | transloco">
      @if (profile.hasValue()) {
        <ui-card><app-person-card [profile]="profile.value()!" nameless /></ui-card>
        @if (profile.value()!.streaks; as streaks) {
          <ui-card [heading]="'badges.streaks' | transloco"><app-streak-list [streaks]="streaks" /></ui-card>
        }
      } @else if (profile.error()) {
        <ui-card>
          <ui-empty
            scene="inviteExpired"
            [heading]="'badges.noProfile' | transloco"
            [text]="'badges.noProfileText' | transloco"
          />
        </ui-card>
      } @else {
        <ui-card><ui-skeleton [lines]="4" /></ui-card>
      }
    </app-outside>
  `,
})
export class PublicPage {
  readonly link = input.required<string>();
  protected readonly profile = get<PublicProfile>(() => ({
    url: `public/profiles/${encodeURIComponent(this.link())}`,
  }));
  protected readonly heading = computed(() =>
    this.profile.hasValue() ? this.profile.value()!.name : tr('common.brand'),
  );
}
