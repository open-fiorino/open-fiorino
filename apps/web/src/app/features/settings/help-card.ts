import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Features } from '../../core/features';
import { urlState } from '../../core/url-state';
import { Card, Field, Icon, UiInput } from '../../ui';
import { HELP, searchHelp } from './help';
import { TranslocoPipe } from '@jsverse/transloco';

/** Questions about the app with a search; a question without an answer goes to the chat or feedback. */
@Component({
  selector: 'app-help-card',
  imports: [TranslocoPipe, Card, Field, Icon, RouterLink, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'settings.help' | transloco" id="pomoc">
      <ng-container uiCardActions>
        @if (features.on('chat')) {
          <a routerLink="/ask">{{ 'settings.askBilans' | transloco }}</a>
        }
      </ng-container>
      <ui-field [label]="'settings.searchHelp' | transloco">
        <input
          uiInput
          type="search"
          [placeholder]="'settings.helpExample' | transloco"
          autocomplete="off"
          [value]="view().question"
          #query
          (input)="view.set({ question: query.value })"
        />
      </ui-field>
      @if (found().length) {
        <div class="faq" data-testid="help">
          @for (x of found(); track x.q) {
            <details>
              <summary>
                <span>{{ x.q }}</span><ui-icon name="chevron" [size]="18" />
              </summary>
              <p>{{ x.a }}</p>
            </details>
          }
        </div>
      } @else {
        <p class="none" role="status">
          <strong>{{ 'settings.noResults' | transloco: { trim: view().question.trim() } }}</strong>
          @if (features.on('chat')) {
            {{ 'settings.askAboutItIn' | transloco }}
            <a routerLink="/ask">{{ 'settings.askBilans' | transloco }}</a>.
          } @else {
            {{ 'settings.askQuestionIn' | transloco }}
            <a routerLink="/feedback">{{ 'common.feedback' | transloco }}</a>.
          }
        </p>
      }
    </ui-card>
  `,
  styles: `
    .faq {
      display: flex;
      flex-direction: column;
    }
    details {
      border-top: 1px solid var(--line);
    }
    details:first-child {
      border-top: 0;
    }
    summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 48px;
      padding: 10px 0;
      font-weight: 500;
      list-style: none;
      cursor: pointer;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary ui-icon {
      flex: none;
      color: var(--text-2);
      transition: transform 0.2s ease;
    }
    details[open] summary ui-icon {
      transform: rotate(180deg);
    }
    details p {
      max-width: 68ch;
      margin: 0;
      padding: 0 0 16px;
    }
    .none {
      margin: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      summary ui-icon {
        transition: none;
      }
    }
  `,
})
export class HelpCard {
  protected readonly features = inject(Features);
  protected readonly view = urlState({ question: '' });
  protected readonly found = computed(() => searchHelp(HELP, this.view().question));
}
