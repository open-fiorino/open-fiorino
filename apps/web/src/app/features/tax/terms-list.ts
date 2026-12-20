import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CalendarButton } from '../../shell/calendar-button';
import { DayPipe, Pill } from '../../ui';
import { inDays, type Term } from './relief-model';

/** Dates with the days left to each; one still ahead can go to the calendar of the device. */
@Component({
  selector: 'app-terms-list',
  imports: [CalendarButton, DayPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol>
      @for (t of terms(); track t.date) {
        <li [class.past]="t.days < 0" data-testid="term">
          <span class="when">
            <strong class="num">{{ t.date | day }}</strong>
            @if (t.days >= 0) {
              <app-calendar-button [uid]="'term-' + t.date" [title]="t.text" [day]="t.date" />
            }
            @if (t.days >= 0 && t.days <= 30) {
              <ui-pill kind="warn">{{ inDays(t.days) }}</ui-pill>
            } @else {
              <span class="meta num">{{ inDays(t.days) }}</span>
            }
          </span>
          <span>{{ t.text }}</span>
        </li>
      }
    </ol>
  `,
  styles: `
    ol {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
      gap: 16px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 12px;
      border-top: 3px solid var(--action);
    }
    /* One under another they are a list like any other. */
    @media (max-width: 480px) {
      li,
      li.past {
        border-top: 1px solid var(--line);
      }
      li:first-child {
        padding-top: 0;
        border-top: 0;
      }
    }
    .past {
      border-top-color: var(--line);
      color: var(--text-2);
    }
    .when {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 8px;
    }
  `,
})
export class TermsList {
  readonly terms = input.required<Term[]>();
  protected readonly inDays = inDays;
}
