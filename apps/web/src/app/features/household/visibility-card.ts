import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api, errorText } from '../../core/api';
import { SortHead, Sort, Avatar, Card, Details, MoneyPipe, Notice, Table, UiInput } from '../../ui';
import { type AccountLevels, type Kind, KIND_NAMES, LEVEL_NAMES, type Visibility } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** The table "who sees which account": one column per person; a select where the member may change it. */
@Component({
  selector: 'app-visibility-card',
  imports: [TranslocoPipe, Avatar, Card, Details, MoneyPipe, Notice, SortHead, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'household.whoSeesWhat' | transloco" [lead]="'household.whoSeesWhatLead' | transloco">
      @if (data().accounts.length) {
        <ui-table [attr.data-scrolls]="data().people.length > 2 || null">
          <table>
            <caption class="visually-hidden">
              {{
                'household.visibilityTable' | transloco
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="name">{{ 'household.accountAndOwner' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="balance">
                  {{ 'household.balance' | transloco }}
                </th>
                @for (p of data().people; track p.id) {
                  <th scope="col">
                    {{
                      p.you
                        ? ('household.youSee' | transloco)
                        : ('household.personSees' | transloco: { name: p.name })
                    }}
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (a of sort.rows(data().accounts); track a.kind + a.id) {
                <tr>
                  <th scope="row" class="lead">
                    <span class="name">{{ a.name }}</span>
                    <span class="sub owner">
                      @if (ownerOf(a); as o) {
                        <ui-avatar [name]="o.name" [tone]="o.tone" [size]="22" />{{
                          o.you ? ('household.yours' | transloco) : o.name
                        }}
                      } @else {
                        <ui-avatar name="W" tone="shared" [size]="22" />{{ 'household.shared' | transloco }}
                      }
                      · {{ kinds[a.kind] }}
                    </span>
                  </th>
                  <td class="right" [attr.data-label]="'household.balance' | transloco">
                    @if (a.balance === null && a.kind !== 'bank') {
                      <span class="meta nowrap">{{ whereSeen[a.kind] | transloco }}</span>
                    } @else {
                      {{ a.balance | money: '' : a.currency ?? 'PLN' }}
                    }
                  </td>
                  @for (l of a.levels; track l.userId) {
                    <td [attr.data-label]="label(l.userId)">
                      @if (a.canChange && l.choices.length) {
                        <select
                          uiInput
                          [attr.aria-label]="label(l.userId) + ': ' + a.name"
                          [value]="l.level"
                          #level
                          (change)="set(a, l.userId, level.value)"
                        >
                          @for (c of l.choices; track c) {
                            <option [value]="c" [selected]="c === l.level">{{ levels[c] }}</option>
                          }
                        </select>
                      } @else {
                        <span [class.hidden]="l.level === 'hidden'">{{ levels[l.level] }}</span>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      } @else {
        <p class="meta">{{ 'household.accountsEmpty' | transloco }}</p>
      }
      @if (error(); as e) {
        <ui-notice kind="error">{{ e }}</ui-notice>
      }
      <ui-details [label]="'household.levelsMeaning' | transloco">
        <p>{{ 'household.levelFullText' | transloco }}</p>
        <p>{{ 'household.levelBalanceText' | transloco }}</p>
        <p>{{ 'household.levelHiddenText' | transloco }}</p>
        <p>
          {{ 'household.sharedText' | transloco }}
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
    /* A column for each person: with more than two the table may scroll on a small screen. */
    select {
      min-width: 140px;
    }
    .owner {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .name {
      display: block;
    }
    .hidden {
      color: var(--text-2);
    }
    /* A long name stands above its picker, a short one beside it. */
    @media (max-width: 760px) {
      td {
        flex-wrap: wrap;
      }
      td[data-label]::before {
        flex: 0 1 auto;
        overflow-wrap: anywhere;
      }
      select {
        margin-left: auto;
      }
    }
  `,
})
export class VisibilityCard {
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  readonly data = input.required<Visibility>();
  readonly changed = output();
  protected readonly kinds = KIND_NAMES;
  /** Where the value of an account without a balance of its own can be seen. */
  protected readonly whereSeen: Record<Kind, string> = {
    bank: 'household.inInvestments',
    broker: 'household.inInvestments',
    loan: 'household.inLoans',
    thing: 'household.inThings',
    deposit: 'household.inDeposits',
  };
  protected readonly levels = LEVEL_NAMES;
  protected readonly error = signal<string | null>(null);
  private readonly people = computed(() => new Map(this.data().people.map((p) => [p.id, p])));

  protected ownerOf(a: AccountLevels) {
    return a.owner === null ? null : (this.people().get(a.owner) ?? null);
  }

  protected label(userId: number) {
    const p = this.people().get(userId);
    return p?.you ? tr('household.youSee') : tr('household.personSeesShort', { name: p?.name ?? '' });
  }

  protected async set(a: AccountLevels, userId: number, level: string) {
    this.error.set(null);
    try {
      await this.api.put('household/visibility', { kind: a.kind, id: a.id, userId, level });
      this.changed.emit();
    } catch (e) {
      this.error.set(errorText(e));
      this.changed.emit();
    }
  }
}
