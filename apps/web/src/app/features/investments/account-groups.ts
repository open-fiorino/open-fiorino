import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Button, DayPipe, Icon, money, MoneyPipe, Pill } from '../../ui';
import { type Account, type Wrapper, WRAPPERS, wrapperLabel } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const GROUP_NAMES: Record<Wrapper, string> = {
  regular: tr('investments.regularAccounts'),
  ike: 'IKE',
  ikze: 'IKZE',
  oki: 'OKI',
  ppk: tr('investments.ppkAccounts'),
};

/** Accounts grouped by type, then by broker; picking one narrows the page to it. */
@Component({
  selector: 'app-account-groups',
  imports: [TranslocoPipe, Button, DayPipe, Icon, MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (g of groups(); track g.type) {
      <section [attr.aria-label]="g.name">
        <h3>{{ g.name }}</h3>
        @for (a of g.accounts; track a.id) {
          <div class="line">
            <button
              type="button"
              class="acc"
              [attr.aria-pressed]="selected() === a.id"
              (click)="pick.emit(a.id)"
            >
              <span class="who">
                <span class="name">{{ a.name }}</span>
                @if (a.brokerLabel !== a.name || a.stated) {
                  <span class="meta"
                    >{{ a.brokerLabel !== a.name ? a.brokerLabel : ''
                    }}{{ a.brokerLabel !== a.name && a.stated ? ' · ' : ''
                    }}{{
                      a.stated ? ('investments.statedOn' | transloco: { date: (a.stated.date | day) }) : ''
                    }}</span
                  >
                }
                <ui-pill>{{ label(a.wrapper) }}</ui-pill>
              </span>
              <span class="num">
                {{ a.value | money: '' : currency() }}
                @if (a.stated; as s) {
                  <span class="meta">{{
                    'investments.changeSince'
                      | transloco: { change: change(s.change), since: (s.since | day) }
                  }}</span>
                }
              </span>
            </button>
            @if (editable() && a.canChange) {
              <button
                uiButton="icon"
                type="button"
                [title]="'investments.changeAccount' | transloco"
                [attr.aria-label]="'investments.changeNamed' | transloco: { name: a.name }"
                (click)="edit.emit(a)"
              >
                <ui-icon name="edit" />
              </button>
            }
          </div>
        }
      </section>
    }
    <div class="total num">
      <span>{{ 'common.total' | transloco }}</span><span>{{ total() | money: '' : currency() }}</span>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    h3 {
      margin: 0;
      font-size: var(--type-s);
      font-weight: 500;
      color: var(--text-2);
    }
    .line {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .acc {
      display: flex;
      flex: 1 1 0;
      min-width: 0;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      padding: 8px 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius-s);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .acc[aria-pressed='true'] {
      border-color: var(--action);
      box-shadow: inset 0 0 0 1px var(--action);
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      min-width: 0;
    }
    .name {
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .num {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .meta {
      color: var(--text-2);
      font-size: var(--type-s);
    }
    .total {
      flex-direction: row;
      justify-content: space-between;
      padding-top: 10px;
      border-top: 1px solid var(--line);
      font-weight: 500;
    }
  `,
})
export class AccountGroups {
  readonly accounts = input.required<Account[]>();
  readonly selected = input<number | null>(null);
  readonly currency = input('PLN');
  readonly pick = output<number>();
  /** Offers to change the accounts the person may change. */
  readonly editable = input(false);
  readonly edit = output<Account>();

  protected readonly label = wrapperLabel;
  protected readonly groups = computed(() =>
    WRAPPERS.map((w) => ({
      type: w.value,
      name: GROUP_NAMES[w.value],
      accounts: this.accounts()
        .filter((a) => a.wrapper === w.value)
        .sort(
          (a, b) => a.brokerLabel.localeCompare(b.brokerLabel, 'pl') || a.name.localeCompare(b.name, 'pl'),
        ),
    })).filter((g) => g.accounts.length),
  );
  protected readonly total = computed(() => this.accounts().reduce((s, a) => s + a.value, 0));
  protected change(x: number) {
    return Math.abs(x) < 0.005
      ? tr('investments.noChange')
      : money(x, { sign: true, currency: this.currency() });
  }
}
