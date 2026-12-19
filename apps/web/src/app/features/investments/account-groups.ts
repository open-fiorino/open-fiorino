import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DayPipe, money, MoneyPipe, Pill } from '../../ui';
import { type Account, type Wrapper, WRAPPERS, wrapperLabel } from './model';

const GROUP_NAMES: Record<Wrapper, string> = {
  regular: 'Zwykłe rachunki',
  ike: 'IKE',
  ikze: 'IKZE',
  oki: 'OKI',
  ppk: 'PPK, emerytalne, liczone osobno',
};

/** Accounts grouped by type, then by broker; picking one narrows the page to it. */
@Component({
  selector: 'app-account-groups',
  imports: [DayPipe, MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (g of groups(); track g.type) {
      <section [attr.aria-label]="g.name">
        <h3>{{ g.name }}</h3>
        @for (a of g.accounts; track a.id) {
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
                  }}{{ a.stated ? 'stan na ' + (a.stated.date | day) : '' }}</span
                >
              }
              <ui-pill>{{ label(a.wrapper) }}</ui-pill>
            </span>
            <span class="num">
              {{ a.value | money: '' : currency() }}
              @if (a.stated; as s) {
                <span class="meta">{{ change(s.change) }} od {{ s.since | day }}, z wpłatami</span>
              }
            </span>
          </button>
        }
      </section>
    }
    <div class="total num">
      <span>Razem</span><span>{{ total() | money: '' : currency() }}</span>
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
    .acc {
      display: flex;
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
    return Math.abs(x) < 0.005 ? 'bez zmian' : money(x, { sign: true, currency: this.currency() });
  }
}
