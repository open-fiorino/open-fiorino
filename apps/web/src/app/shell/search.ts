import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  linkedSignal,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { get, latest } from '../core/api';
import { Features } from '../core/features';
import { Dialog, Field, Icon, plural, UiInput } from '../ui';
import type { NavItem } from './nav';
import { type Found, groups, type Hit, MIN_QUERY } from './search-model';
import { debounce } from '../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../core/i18n';

/**
 * The app-wide search (Ctrl+K or ⌘K): screens, transactions, instruments, envelopes and loans the person
 * may see, and a question to the chat when it is on. Arrows walk the results, Enter opens one.
 */
@Component({
  selector: 'app-search',
  imports: [TranslocoPipe, Dialog, Field, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'shell.searchOrAsk' | transloco" [(open)]="open">
      <div class="search">
        <ui-field [label]="'shell.searchHint' | transloco">
          <input
            uiInput
            type="text"
            role="combobox"
            autocomplete="off"
            enterkeyhint="go"
            aria-autocomplete="list"
            aria-controls="search-results"
            [attr.aria-expanded]="hits().length > 0"
            [attr.aria-activedescendant]="current()?.id ?? null"
            data-testid="search-input"
            [(ngModel)]="text"
            (keydown)="key($event)"
            #field
          />
        </ui-field>
        <p class="visually-hidden" aria-live="polite">{{ status() }}</p>
        <div
          id="search-results"
          role="listbox"
          [attr.aria-label]="'shell.searchResults' | transloco"
          class="results"
        >
          @for (g of results(); track g.id) {
            <div role="group" [attr.aria-labelledby]="'search-' + g.id" class="group">
              <div class="heading" role="presentation" [id]="'search-' + g.id">{{ g.heading }}</div>
              @for (h of g.hits; track h.id) {
                <div
                  role="option"
                  class="hit"
                  [id]="h.id"
                  [attr.aria-selected]="h.id === current()?.id"
                  [class.on]="h.id === current()?.id"
                  (mousemove)="pick(h)"
                  (click)="go(h)"
                >
                  <span class="label">{{ h.label }}</span>
                  @if (h.meta) {
                    <span class="meta">{{ h.meta }}</span>
                  }
                  @if (h.id === current()?.id) {
                    <ui-icon name="arrow" [size]="16" />
                  }
                </div>
              }
            </div>
          }
        </div>
        @if (!hits().length) {
          <p class="meta none">
            {{ text().trim().length < minimum ? ('shell.typeTwoCharacters' | transloco) : nothing() }}
          </p>
        }
        <p class="meta keys" aria-hidden="true">
          <kbd>↑</kbd><kbd>↓</kbd> {{ 'shell.keysPick' | transloco }}
          <kbd>{{ 'shell.keyEnter' | transloco }}</kbd> {{ 'shell.keysOpen' | transloco }}
          <kbd>{{ 'shell.keyEscape' | transloco }}</kbd> {{ 'shell.keysClose' | transloco }}
        </p>
      </div>
    </ui-dialog>
  `,
  styles: `
    .search {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .results {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: min(420px, 55dvh);
      margin: 0 calc(-1 * var(--dialog-pad, 24px));
      padding: 0 calc(var(--dialog-pad, 24px) - 8px);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .results:empty {
      display: none;
    }
    .group {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .heading {
      padding: 4px 8px;
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 500;
    }
    .hit {
      display: flex;
      align-items: center;
      gap: 4px 12px;
      min-height: 44px;
      padding: 6px 8px;
      border-radius: var(--radius-s);
      cursor: pointer;
    }
    .hit.on {
      background: var(--sunk);
      box-shadow: inset 3px 0 0 var(--focus);
    }
    .label {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .hit .meta {
      flex: 0 1 auto;
      min-width: 0;
      text-align: right;
      overflow-wrap: anywhere;
    }
    .hit ui-icon {
      flex: none;
      color: var(--text-2);
    }
    .none {
      margin: 0;
    }
    .keys {
      margin: 0;
      font-size: var(--type-s);
    }
    kbd {
      margin-right: 3px;
      padding: 0 5px;
      border: 1px solid var(--line);
      border-radius: var(--radius-xs);
      background: var(--bg);
      font: inherit;
    }
    @media (max-width: 760px) {
      .hit {
        flex-wrap: wrap;
      }
      .hit .meta {
        flex-basis: 100%;
        order: 2;
        text-align: left;
      }
      .keys {
        display: none;
      }
    }
  `,
})
export class Search {
  readonly open = model(false);
  /** Screens of the menu, already without the pillars and add-ons that are off. */
  readonly screens = input.required<NavItem[]>();
  private readonly router = inject(Router);
  private readonly features = inject(Features);
  protected readonly minimum = MIN_QUERY;

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  protected readonly text = signal('');
  private readonly query = signal('');
  private readonly found = get<Found>(() => {
    const q = this.query();
    return this.open() && q.length >= MIN_QUERY ? { url: 'search', query: { q } } : undefined;
  });
  /** Kept while the next answer is on its way, so the list does not blink while typing. */
  private readonly last = latest(this.found);
  private readonly chat = get<{ enabled: boolean }>(() =>
    this.open() && this.features.on('chat') ? { url: 'chat' } : undefined,
  );

  protected readonly results = computed(() =>
    groups(this.text(), this.screens(), this.query() ? this.last() : undefined, {
      on: (f) => this.features.on(f),
      chat: !!this.chat.value()?.enabled,
    }),
  );
  protected readonly hits = computed(() => this.results().flatMap((g) => g.hits));
  private readonly index = linkedSignal({ source: this.hits, computation: () => 0 });
  protected readonly current = computed<Hit | undefined>(() => this.hits()[this.index()]);

  protected readonly status = computed(() => {
    const n = this.hits().length;
    if (!this.text().trim()) return '';
    return n ? `${n} ${plural(n, 'shell.resultCount')}` : tr('shell.noResults');
  });
  protected readonly nothing = computed(() =>
    this.found.isLoading() ? tr('shell.searching') : tr('shell.nothingFits', { trim: this.text().trim() }),
  );

  constructor() {
    debounce(this.text, this.query, 200);
    effect(() => {
      if (!this.open()) {
        this.text.set('');
        this.query.set('');
      }
    });
    effect(() => {
      const el = this.field()?.nativeElement;
      if (el && this.open()) setTimeout(() => el.focus());
    });
  }

  protected key(e: KeyboardEvent) {
    const n = this.hits().length;
    const moves: Record<string, () => number> = {
      ArrowDown: () => (this.index() + 1) % n,
      ArrowUp: () => (this.index() - 1 + n) % n,
      Home: () => 0,
      End: () => n - 1,
    };
    if (e.key in moves && n && (e.key.startsWith('Arrow') || e.ctrlKey)) {
      e.preventDefault();
      this.index.set(moves[e.key]());
      document.getElementById(this.current()!.id)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === tr('shell.keyEnter')) {
      e.preventDefault();
      const h = this.current();
      if (h) this.go(h);
    }
  }

  protected pick(h: Hit) {
    this.index.set(this.hits().indexOf(h));
  }

  protected go(h: Hit) {
    this.open.set(false);
    void this.router.navigate([h.path], { queryParams: h.query ?? {} });
  }
}
