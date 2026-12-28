import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import { Header } from '../../shell/header';
import {
  Actions,
  Button,
  Card,
  Choices,
  DayPipe,
  Facts,
  Field,
  Form,
  MoneyPipe,
  Notice,
  type Option,
  Segmented,
  Skeleton,
  UiInput,
  UiNumber,
} from '../../ui';
import {
  CAPITALIZATIONS,
  type Capitalization,
  type Deposit,
  type DepositTransfer,
  type Outlook,
  transferText,
} from './deposit-model';

const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK'];
type Length = 'months' | 'endOn';

/** Adds a term deposit, or changes a saved one: its terms, what it gives at the end, and the transfer that opened it. */
@Component({
  selector: 'app-deposit-form-page',
  imports: [
    Actions,
    Button,
    Card,
    Choices,
    DayPipe,
    Facts,
    Failure,
    Field,
    Form,
    FormsModule,
    Header,
    MoneyPipe,
    Notice,
    RouterLink,
    Segmented,
    Skeleton,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!canWrite()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <ui-notice>{{ 'deposits.viewerOnly' | transloco }}</ui-notice>
        <ui-actions>
          <a uiButton="secondary" routerLink="/accounts">{{ 'deposits.back' | transloco }}</a>
        </ui-actions>
      </div>
    } @else if (saved.error()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <app-failure [of]="saved" />
      </div>
    } @else if (id() && !filled()) {
      <div class="stack">
        <app-header [heading]="heading()" />
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      </div>
    } @else {
      <form [uiForm]="form" (submitted)="save()">
        <app-header [heading]="heading()" />
        <ui-card>
          <div class="form-grid">
            <ui-field [label]="'deposits.bank' | transloco" [example]="'deposits.bankExample' | transloco">
              <input uiInput name="bank" required maxlength="60" [(ngModel)]="bank" />
            </ui-field>
            <ui-field [label]="'deposits.owner' | transloco">
              <select uiInput name="owner" [(ngModel)]="owner">
                @for (p of people(); track p.id) {
                  <option [ngValue]="p.id">{{ p.name }}</option>
                }
                <option ngValue="shared">{{ 'deposits.shared' | transloco }}</option>
              </select>
            </ui-field>
            <ui-field [label]="'deposits.amount' | transloco" [suffix]="currency()">
              <input
                uiInput
                uiNumber
                name="amount"
                min="0.01"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="amount"
              />
            </ui-field>
            <ui-field [label]="'deposits.currency' | transloco">
              <select uiInput name="currency" [(ngModel)]="currency">
                @for (c of currencies; track c) {
                  <option [ngValue]="c">{{ c }}</option>
                }
              </select>
            </ui-field>
            <ui-field [label]="'deposits.rateField' | transloco" suffix="%">
              <input
                uiInput
                uiNumber
                name="rate"
                min="0"
                max="100"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="rate"
              />
            </ui-field>
            <ui-field [label]="'deposits.startOn' | transloco">
              <input uiInput type="date" name="startOn" required [(ngModel)]="startOn" />
            </ui-field>
          </div>
          <ui-segmented [label]="'deposits.length' | transloco" [options]="lengths" [(value)]="length" />
          <div class="form-grid">
            @if (length() === 'months') {
              <ui-field [label]="'deposits.months' | transloco">
                <input
                  uiInput
                  uiNumber
                  name="months"
                  min="1"
                  max="600"
                  step="1"
                  inputmode="numeric"
                  required
                  [(ngModel)]="months"
                />
              </ui-field>
            } @else {
              <ui-field [label]="'deposits.endOn' | transloco">
                <input uiInput type="date" name="endOn" required [min]="startOn()" [(ngModel)]="endOn" />
              </ui-field>
            }
            <ui-field [label]="'deposits.capitalization' | transloco">
              <select uiInput name="capitalization" [(ngModel)]="capitalization">
                @for (c of capitalizations; track c.value) {
                  <option [ngValue]="c.value">{{ c.label }}</option>
                }
              </select>
            </ui-field>
          </div>
        </ui-card>

        <ui-card [heading]="'deposits.atTheEnd' | transloco" data-testid="outlook">
          @if (outlook(); as o) {
            <dl uiFacts>
              <dt>{{ 'deposits.endOn' | transloco }}</dt>
              <dd data-testid="outlook-end">{{ o.endOn | day }}</dd>
              <dt>{{ 'deposits.interest' | transloco }}</dt>
              <dd data-testid="outlook-interest">{{ o.interest | money: '' : currency() }}</dd>
              <dt>{{ 'deposits.tax' | transloco }}</dt>
              <dd data-testid="outlook-tax">{{ -o.tax | money: 'sign' : currency() }}</dd>
              <dt>{{ 'deposits.atEnd' | transloco }}</dt>
              <dd class="total" data-testid="outlook-total">{{ o.atEnd | money: '' : currency() }}</dd>
            </dl>
            <p class="meta">{{ 'deposits.outlookNote' | transloco: { days: o.days } }}</p>
          } @else {
            <p class="meta">{{ 'deposits.outlookEmpty' | transloco }}</p>
          }
        </ui-card>

        <ui-card [heading]="'deposits.startTransfer' | transloco" data-testid="start-transfer">
          <p class="meta">{{ 'deposits.startTransferText' | transloco }}</p>
          @if (transferOptions().length > 1) {
            <ui-choices
              [label]="'deposits.startTransfer' | transloco"
              [options]="transferOptions()"
              [value]="startTxId()"
              (valueChange)="pick($event)"
            />
          } @else {
            <p class="meta" data-testid="no-transfer">{{ 'deposits.noTransferFound' | transloco }}</p>
          }
        </ui-card>

        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          <a uiButton="secondary" [routerLink]="back()">{{ 'common.cancel' | transloco }}</a>
        </ui-actions>
      </form>
    }
  `,
  styles: `
    ui-segmented {
      display: block;
      margin: 16px 0;
    }
  `,
})
export class DepositFormPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly auth = inject(Auth);
  protected readonly canWrite = this.auth.canWrite;
  protected readonly form = new Submit();
  /** Set when changing a saved deposit. */
  readonly id = input<string>();

  protected readonly currencies = CURRENCIES;
  protected readonly capitalizations = CAPITALIZATIONS;
  protected readonly lengths: Option<Length>[] = [
    { value: 'months', label: tr('deposits.lengthMonths') },
    { value: 'endOn', label: tr('deposits.lengthEndOn') },
  ];
  protected readonly bank = signal('');
  protected readonly owner = signal<number | 'shared'>('shared');
  protected readonly currency = signal('PLN');
  protected readonly amount = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly startOn = signal(today());
  protected readonly length = signal<Length>('months');
  protected readonly months = signal<number | null>(3);
  protected readonly endOn = signal('');
  protected readonly capitalization = signal<Capitalization>('end');
  /** The chosen transfer; `0` is none. */
  protected readonly startTxId = signal(0);
  /** Whether the person chose a transfer, so a new proposal does not override it. */
  private readonly chosen = signal(false);
  protected readonly filled = signal(false);

  protected readonly heading = computed(() => (this.id() ? tr('deposits.edit') : tr('deposits.add')));
  protected readonly back = computed(() => (this.id() ? `/accounts/deposits/${this.id()}` : '/accounts'));

  protected readonly saved = get<Deposit>(() =>
    this.id() && this.canWrite() ? { url: `deposits/${this.id()}` } : undefined,
  );
  private readonly household = get<{ people: { id: number; name: string; disabled: boolean }[] }>(() =>
    this.canWrite() ? { url: 'household' } : undefined,
  );
  protected readonly people = computed(() =>
    (this.household.value()?.people ?? []).filter((p) => !p.disabled),
  );

  /** The terms as the server reads them, when they are whole enough to count. */
  private readonly terms = computed(() => {
    const [amount, rate, startOn] = [this.amount(), this.rate(), this.startOn()];
    const byMonths = this.length() === 'months';
    const months = this.months();
    const endOn = this.endOn();
    if (!amount || amount <= 0 || rate === null || rate < 0 || rate > 100 || !startOn) return null;
    if (byMonths ? !months || months < 1 || !Number.isInteger(months) : !endOn || endOn < startOn)
      return null;
    return {
      amount,
      rate,
      startOn,
      ...(byMonths ? { months: months! } : { endOn }),
      capitalization: this.capitalization(),
    };
  });
  private readonly outlookRead = get<Outlook>(() => {
    const t = this.terms();
    return t ? { url: 'deposits/outlook', query: t } : undefined;
  });
  private readonly lastOutlook = latest(this.outlookRead);
  protected readonly outlook = computed(() => (this.terms() ? this.lastOutlook() : undefined));

  private readonly matchRead = get<DepositTransfer[]>(() => {
    const t = this.terms();
    return t && this.canWrite()
      ? {
          url: 'deposits/transfers',
          query: { amount: t.amount, date: t.startOn, way: 'out', currency: this.currency() },
        }
      : undefined;
  });
  private readonly matches = latest(this.matchRead);
  /** Transfers to pick from: the saved one first, then those that match, then none. */
  protected readonly transferOptions = computed<Option<number>[]>(() => {
    const own = this.saved.value()?.full?.startTx;
    const found = [...(own ? [own] : []), ...(this.matches() ?? []).filter((t) => t.id !== own?.id)];
    return [
      ...found.map((t) => ({ value: t.id, label: transferText(t), note: t.description })),
      { value: 0, label: tr('deposits.noTransfer') },
    ];
  });

  constructor() {
    effect(() => {
      if (this.filled() || this.id()) return;
      const me = this.auth.user()?.id;
      if (me) this.owner.set(me);
      this.filled.set(true);
    });
    effect(() => {
      if (this.filled() || !this.id()) return;
      const d = this.saved.value();
      if (!d?.full) return;
      this.bank.set(d.bank);
      this.owner.set(d.full.owner ?? 'shared');
      this.currency.set(d.currency);
      this.amount.set(d.full.amount);
      this.rate.set(d.full.rate);
      this.startOn.set(d.full.startOn);
      this.length.set('endOn');
      this.endOn.set(d.endOn ?? '');
      this.capitalization.set(d.full.capitalization);
      this.startTxId.set(d.full.startTx?.id ?? 0);
      this.chosen.set(true);
      this.filled.set(true);
    });
    // The closest matching transfer is proposed until the person picks one.
    effect(() => {
      const first = this.matches()?.[0];
      if (!this.chosen()) this.startTxId.set(first?.id ?? 0);
    });
  }

  protected pick(id: number) {
    this.chosen.set(true);
    this.startTxId.set(id);
  }

  protected async save() {
    const id = this.id();
    const body = {
      bank: this.bank(),
      owner: this.owner(),
      currency: this.currency(),
      amount: this.amount(),
      rate: this.rate(),
      startOn: this.startOn(),
      months: this.length() === 'months' ? this.months() : null,
      endOn: this.length() === 'endOn' ? this.endOn() : null,
      capitalization: this.capitalization(),
      startTxId: this.startTxId() || null,
    };
    let to = id;
    const ok = await this.form.run(async () => {
      if (id) await this.api.put(`deposits/${id}`, body);
      else to = String((await this.api.post<{ id: number }>('deposits', body)).id);
    });
    if (ok) await this.router.navigate(['/accounts/deposits', to]);
  }
}
