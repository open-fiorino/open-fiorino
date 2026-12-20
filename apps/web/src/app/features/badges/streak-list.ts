import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Picture, plural } from '../../ui';
import { drawnMonths } from './model';
import type { PublicProfile } from './public-model';
import { STREAK_TEXTS } from './texts';

/** Streaks as others see them: how many months, without where the gaps are. */
@Component({
  selector: 'app-streak-list',
  imports: [Picture, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (s of streaks(); track s.id) {
        <li>
          <ui-picture [of]="{ kind: 'streak', name: s.id, months: drawn(s.months), missed: [] }" />
          <strong>{{ texts[s.id].name }}</strong>
          @if (s.home) {
            <span class="visually-hidden">{{ 'badges.signHome' | transloco }}</span>
          }
          <span class="meta">{{ months(s.months) }} {{ texts[s.id].of }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-wrap: anywhere;
    }
    ui-picture {
      max-width: 140px;
    }
  `,
})
export class StreakList {
  readonly streaks = input.required<NonNullable<PublicProfile['streaks']>>();
  protected readonly texts = STREAK_TEXTS;
  /** Their last three years. */
  protected readonly drawn = (count: number) => drawnMonths({ count, missed: [] }).count;
  protected readonly months = (n: number) => plural(n, 'badges.monthCount');
}
