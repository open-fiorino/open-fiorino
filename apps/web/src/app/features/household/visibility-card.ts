import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api, errorText } from '../../core/api';
import { Avatar, Card, Details, MoneyPipe, Notice, Table, UiInput } from '../../ui';
import { type AccountLevels, KIND_NAMES, LEVEL_NAMES, type Visibility } from './model';

/** The table "who sees which account": one column per person; a select where the member may change it. */
@Component({
  selector: 'app-visibility-card',
  imports: [Avatar, Card, Details, MoneyPipe, Notice, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Kto widzi które konto"
      lead="Swoje konta ustawia tylko ich właściciel. Zmiany zapisują się od razu."
    >
      @if (data().accounts.length) {
        <ui-table>
          <table>
            <caption class="visually-hidden">
              Widoczność kont dla domowników
            </caption>
            <thead>
              <tr>
                <th scope="col">Konto i właściciel</th>
                <th scope="col" class="right">Saldo</th>
                @for (p of data().people; track p.id) {
                  <th scope="col">{{ p.you ? 'Ty widzisz' : p.name + ' widzi' }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (a of data().accounts; track a.kind + a.id) {
                <tr>
                  <th scope="row" class="lead">
                    <span class="name">{{ a.name }}</span>
                    <span class="sub owner">
                      @if (ownerOf(a); as o) {
                        <ui-avatar [name]="o.name" [tone]="o.tone" [size]="22" />{{
                          o.you ? 'Twoje' : o.name
                        }}
                      } @else {
                        <ui-avatar name="W" tone="shared" [size]="22" />Wspólne
                      }
                      · {{ kinds[a.kind] }}
                    </span>
                  </th>
                  <td class="right" data-label="Saldo">
                    @if (a.balance === null && a.kind !== 'bank') {
                      <span class="meta nowrap">{{
                        a.kind === 'loan' ? 'w Kredytach' : 'w Inwestycjach'
                      }}</span>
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
        <p class="meta">Jeszcze nie ma kont. Pojawią się tu po pierwszym imporcie.</p>
      }
      @if (error(); as e) {
        <ui-notice kind="error">{{ e }}</ui-notice>
      }
      <ui-details label="Co znaczą poziomy">
        <p>Pełny podgląd: saldo, transakcje, operacje i harmonogram kredytu.</p>
        <p>Tylko saldo: saldo albo wartość, bez transakcji. Do sum wydatków konto się nie wlicza.</p>
        <p>Ukryte: tej osobie konto się nie pokazuje i nie wlicza się do jej sum.</p>
        <p>
          Wspólne konta dorośli widzą w całości. Dziecko widzi najwyżej saldo cudzego albo wspólnego konta.
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
    select {
      min-width: 150px;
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
  `,
})
export class VisibilityCard {
  private readonly api = inject(Api);
  readonly data = input.required<Visibility>();
  readonly changed = output();
  protected readonly kinds = KIND_NAMES;
  protected readonly levels = LEVEL_NAMES;
  protected readonly error = signal<string | null>(null);
  private readonly people = computed(() => new Map(this.data().people.map((p) => [p.id, p])));

  protected ownerOf(a: AccountLevels) {
    return a.owner === null ? null : (this.people().get(a.owner) ?? null);
  }

  protected label(userId: number) {
    const p = this.people().get(userId);
    return p?.you ? 'Ty widzisz' : `${p?.name ?? ''} widzi`;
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
