import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Features } from '../../core/features';
import { urlState } from '../../core/url-state';
import { Card, Field, Icon, UiInput } from '../../ui';
import { HELP, searchHelp } from './help';

/** Questions about the app with a search; a question without an answer goes to the chat or feedback. */
@Component({
  selector: 'app-help-card',
  imports: [Card, Field, Icon, RouterLink, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Pomoc" id="pomoc">
      <ng-container uiCardActions>
        @if (features.on('chat')) {
          <a routerLink="/zapytaj">Zapytaj Bilans</a>
        }
      </ng-container>
      <ui-field label="Szukaj w pomocy">
        <input
          uiInput
          type="search"
          placeholder="np. hasło do PDF"
          autocomplete="off"
          [value]="view().pytanie"
          (input)="view.set({ pytanie: $any($event.target).value })"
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
          <strong>Brak wyników dla „{{ view().pytanie.trim() }}”.</strong>
          @if (features.on('chat')) {
            Zapytaj o to w <a routerLink="/zapytaj">Zapytaj Bilans</a>.
          } @else if (features.on('feedback')) {
            Zadaj pytanie w <a routerLink="/feedback">Feedback</a>.
          } @else {
            Spróbuj innego słowa.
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
      font-weight: 600;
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
  protected readonly view = urlState({ pytanie: '' });
  protected readonly found = computed(() => searchHelp(HELP, this.view().pytanie));
}
