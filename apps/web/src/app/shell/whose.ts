import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Api, get } from '../core/api';
import { Auth } from '../core/auth';
import { remembered } from '../core/remembered';
import { Avatar, Icon } from '../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../core/i18n';

interface Person {
  id: number;
  name: string;
  disabled: boolean;
  you: boolean;
  tone: number;
}

type Whose = number | 'shared' | null;

interface Choice {
  value: Whose;
  label: string;
  note: string;
  avatar: string;
  tone: number | 'household' | 'shared';
}

/**
 * "Whose money": the whole household, one person or the shared accounts, for every screen of this device.
 * Hidden while the household has one person.
 */
@Component({
  selector: 'app-whose',
  imports: [TranslocoPipe, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.narrow]': 'narrow()' },
  template: `
    @if (choices().length > 3) {
      <details #d>
        <summary>
          <ui-avatar [name]="current().avatar" [tone]="current().tone" [size]="26" />
          <span class="text"
            ><span class="label">{{ 'shell.whoseMoney' | transloco }}</span
            ><strong>{{ current().label }}</strong></span
          >
          <ui-icon name="chevron" [size]="18" />
        </summary>
        <div class="list" role="group" [attr.aria-label]="'shell.whoseMoney' | transloco">
          @for (c of choices(); track c.value) {
            <button
              type="button"
              [attr.aria-pressed]="c.value === whose()"
              (click)="pick(c.value); d.open = false"
            >
              <ui-avatar [name]="c.avatar" [tone]="c.tone" [size]="26" />
              <span class="text"
                ><strong>{{ c.label }}</strong
                ><span class="label">{{ c.note }}</span></span
              >
            </button>
          }
        </div>
      </details>
    }
  `,
  styles: `
    details {
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
    }
    summary,
    button {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 48px;
      padding: 6px 12px;
      border: 0;
      border-radius: var(--radius);
      background: none;
      color: var(--text);
      text-align: left;
      cursor: pointer;
    }
    summary {
      list-style: none;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary ui-icon {
      margin-left: auto;
      color: var(--text-2);
    }
    details[open] summary ui-icon {
      transform: rotate(180deg);
    }
    /* In a menu of icons only the face shows; the list opens beside it. */
    :host(.narrow) details {
      position: relative;
    }
    :host(.narrow) summary {
      padding: 6px 9px;
    }
    :host(.narrow) summary > :not(ui-avatar) {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    :host(.narrow) .list {
      position: absolute;
      z-index: 1;
      top: 0;
      left: calc(100% + 8px);
      width: 240px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.25;
    }
    .text > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .label {
      color: var(--text-2);
      font-size: var(--type-s);
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px;
      border-top: 1px solid var(--line);
    }
    button:hover {
      background: var(--sunk);
    }
    button[aria-pressed='true'] {
      background: var(--sunk);
      font-weight: 500;
    }
  `,
})
export class WhoseMenu {
  readonly narrow = input(false);
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly household = get<{ household: string; people: Person[] }>(() => ({ url: 'household' }));
  /** The same people as last time until the server answers, so the menu does not grow. */
  private readonly people = computed<Person[]>(
    () =>
      this.household.value()?.people ?? remembered.get<Person[]>(this.auth.user()?.id ?? 0, 'people') ?? [],
  );
  protected readonly whose = computed<Whose>(() => this.auth.user()?.whose ?? null);
  protected readonly choices = computed<Choice[]>(() => {
    const people = this.people().filter((p) => !p.disabled);
    return [
      {
        value: null,
        label: tr('common.wholeHousehold'),
        note: tr('shell.everythingYouSee'),
        avatar: 'D',
        tone: 'household',
      },
      ...people.map((p) => ({
        value: p.id,
        label: p.name,
        note: p.you ? tr('shell.yourAccounts') : tr('shell.whatTheyShare'),
        avatar: p.name,
        tone: p.tone,
      })),
      {
        value: 'shared',
        label: tr('shell.shared'),
        note: tr('shell.sharedAccounts'),
        avatar: 'W',
        tone: 'shared',
      },
    ];
  });
  protected readonly current = computed(
    () => this.choices().find((c) => c.value === this.whose()) ?? this.choices()[0],
  );

  /** The colour of the signed-in person, for the profile at the bottom of the menu. */
  readonly myTone = computed(() => this.people().find((p) => p.you)?.tone ?? 0);

  constructor() {
    effect(() => {
      const [user, people] = [this.auth.user(), this.household.value()?.people];
      if (user && people)
        remembered.set(
          user.id,
          'people',
          people.map(({ id, name, disabled, you, tone }) => ({ id, name, disabled, you, tone })),
        );
    });
  }

  protected async pick(whose: Whose) {
    if (whose === this.whose()) return;
    await this.api.put('household/whose', { whose: whose ?? 'all' });
    location.reload();
  }
}
