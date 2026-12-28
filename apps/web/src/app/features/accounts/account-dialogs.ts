import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import {
  Actions,
  addDays,
  Button,
  day,
  DayPipe,
  Dialog,
  Facts,
  Field,
  Form,
  MoneyPipe,
  Skeleton,
  UiInput,
  UiNumber,
} from '../../ui';
import type { BankAccount } from '../transactions/model';
import { type DayTotal, startFrom } from './model';

/** The balance from the bank at the end of a chosen day; the start before the first transaction is counted at once. */
@Component({
  selector: 'app-balance-form',
  imports: [
    Actions,
    Button,
    DayPipe,
    Facts,
    Failure,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Skeleton,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="save()">
      <ng-content />
      @if (account(); as a) {
        <div class="form-grid">
          <ui-field
            [label]="
              a.currency === 'PLN'
                ? ('accounts.balanceInZloty' | transloco)
                : ('accounts.balanceIn' | transloco: { currency: a.currency })
            "
          >
            <input uiInput name="balance" uiNumber step="0.01" required [(ngModel)]="balance" />
          </ui-field>
          <ui-field [label]="'accounts.endOfDay' | transloco" [error]="outside()">
            <input
              uiInput
              name="balanceDate"
              type="date"
              required
              [attr.min]="from()"
              [max]="today"
              [(ngModel)]="date"
            />
          </ui-field>
        </div>
        <div aria-live="polite">
          @if (counted(); as c) {
            <dl uiFacts data-testid="counted">
              @if (c.from) {
                <dt>{{ 'accounts.beforeFirst' | transloco: { day: (c.from | day) } }}</dt>
                <dd>{{ c.start | money: '' : a.currency }}</dd>
              }
              <dt>{{ 'accounts.todayOn' | transloco: { day: (today | day) } }}</dt>
              <dd>{{ c.now | money: '' : a.currency }}</dd>
            </dl>
          } @else {
            <p class="meta">
              {{
                from()
                  ? ('accounts.typeBalanceFrom' | transloco: { day: (from()! | day) })
                  : ('accounts.typeBalance' | transloco)
              }}
            </p>
          }
        </div>
      } @else if (data.error()) {
        <app-failure small [of]="data" />
      } @else {
        <ui-skeleton [block]="120" />
      }
      <ui-actions>
        @if (!data.error()) {
          <button uiButton [busy]="form.busy()" [disabled]="!account()">
            {{ 'transactions.saveBalance' | transloco }}
          </button>
        }
        <button uiButton="link" type="button" (click)="dismissed.emit()">{{ later() }}</button>
      </ui-actions>
    </form>
  `,
})
export class BalanceForm {
  private readonly api = inject(Api);
  readonly accountId = input.required<number>();
  /** The button that leaves without saving: "Anuluj" or "Zrobię to później". */
  readonly later = input.required<string>();
  readonly saved = output();
  readonly dismissed = output();
  protected readonly data = get<BankAccount & { days: DayTotal[] | null }>(() => ({
    url: `bank/accounts/${this.accountId()}`,
  }));
  protected readonly account = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  protected readonly form = new Submit();
  protected readonly today = today();
  protected readonly balance = signal<number | null>(null);
  protected readonly date = signal(this.today);
  private readonly days = computed(() => this.account()?.days ?? []);
  protected readonly from = computed(() => (this.days()[0] ? addDays(this.days()[0]!.date, -1) : null));
  /** What the field of the day says when the typed day is before the history or after today. */
  protected readonly outside = computed(() => {
    const d = this.date();
    const from = this.from();
    if (!d || (d <= this.today && (!from || d >= from))) return '';
    return from
      ? tr('accounts.dayBetween', { from: day(from), today: day(this.today) })
      : tr('accounts.dayUntil', { today: day(this.today) });
  });
  protected readonly counted = computed(() => {
    const balance = this.balance();
    if (balance === null || !this.date()) return null;
    return startFrom(balance, this.date(), this.days(), this.today);
  });

  constructor() {
    effect(() => {
      const a = this.account();
      if (a) untracked(() => this.balance.set(a.balance));
    });
  }

  protected async save() {
    if (this.outside()) return;
    const body = { balance: Number(this.balance()), balanceDate: this.date() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${this.accountId()}`, body)))) return;
    this.saved.emit();
  }
}

/** The balance form in a window, from "Podaj saldo" and "Zmień saldo". */
@Component({
  selector: 'app-balance-dialog',
  imports: [BalanceForm, Dialog, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'accounts.balanceOf' | transloco: { name: account().name }" [(open)]="open">
      @if (open()) {
        <app-balance-form
          [accountId]="account().id"
          [later]="'common.cancel' | transloco"
          (saved)="open.set(false); saved.emit()"
          (dismissed)="open.set(false)"
        >
          <p class="meta">{{ 'transactions.setBalanceText' | transloco }}</p>
        </app-balance-form>
      }
    </ui-dialog>
  `,
})
export class BalanceDialog {
  readonly account = input.required<BankAccount>();
  readonly open = model(false);
  readonly saved = output();
}

/** A new name of an account. */
@Component({
  selector: 'app-name-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'accounts.rename' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-field [label]="'common.name' | transloco">
          <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
        </ui-field>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          <button uiButton="link" type="button" (click)="open.set(false)">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class NameDialog {
  private readonly api = inject(Api);
  readonly account = input.required<BankAccount>();
  readonly open = model(false);
  readonly saved = output();
  protected readonly form = new Submit();
  protected readonly name = signal('');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.name.set(this.account().name);
      this.form.reset();
    });
  }

  protected async save() {
    const body = { name: this.name().trim() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${this.account().id}`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}
