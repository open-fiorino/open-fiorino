import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Auth } from '../../core/auth';
import { Card, Details, Meter, money, MoneyPipe, Pill, QuantityPipe, Button } from '../../ui';
import { PaidDialog } from './paid-dialog';
import {
  ABOUT,
  bar,
  type IkzeLimit,
  type Limit,
  type ReliefAccount,
  type ReliefPerson,
  status,
  type TaxForm,
} from './relief-model';
import { TaxRateDialog } from './tax-rate-dialog';
import { Sign } from '../badges/sign';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const NAMES = { ike: 'IKE', ikze: 'IKZE' } as const;

/** One IKE or IKZE limit of a person in a year: paid, left or over. */
@Component({
  selector: 'app-limit-card',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    Details,
    Meter,
    MoneyPipe,
    PaidDialog,
    Pill,
    QuantityPipe,
    Sign,
    TaxRateDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="heading()" [attr.data-testid]="kind() + '-' + person().id">
      @if (limit(); as l) {
        <div class="head">
          <p class="paid">
            <strong class="num nowrap">{{ l.paid | money }}</strong>
            <span class="meta">{{ 'tax.paidOfLimit' | transloco: { limit: (l.limit | money) } }}</span>
          </p>
          @if (l.over) {
            <ui-pill kind="err">{{ 'tax.limitExceeded' | transloco }}</ui-pill>
          } @else {
            <span class="num pct">{{ pct(l.share) }}</span>
          }
        </div>
        <ui-meter [parts]="bars()" />
        <p [class.over]="now().over" data-testid="limit-status">{{ now().text }}</p>
        @if (sign()) {
          <app-sign of="futureAccount" />
        }
        @if (noRelief()) {
          <p>{{ 'tax.cardNoRelief' | transloco }}</p>
        } @else if (ikze(); as z) {
          <p>
            {{ 'tax.lowersTax' | transloco }} <strong class="num nowrap">{{ z.benefit | money }}</strong>{{
              'tax.fullDepositBy' | transloco
            }}
            <strong class="num nowrap">{{ z.fullBenefit | money }}</strong>
            {{ 'tax.atRate' | transloco: { rate: (person().settings.rate | qty) } }}
          </p>
        }
        <ul class="accounts">
          @for (a of l.accounts; track a.id) {
            <li>
              <span>
                {{ a.name }} · {{ a.broker }}: <strong class="num nowrap">{{ a.paid | money }}</strong>
                <span class="meta">{{ origin(a) }}</span>
              </span>
              @if (a.canChange && canWrite()) {
                <button uiButton="link" type="button" (click)="edit(a)">
                  {{ 'tax.fixDeposits' | transloco }}
                </button>
              }
            </li>
          }
        </ul>
        @if (kind() === 'ikze' && person().me && canImport()) {
          <p>
            <button uiButton="link" type="button" aria-haspopup="dialog" (click)="rating.set(true)">
              {{ 'tax.rateAndBusiness' | transloco }}
            </button>
          </p>
          <app-tax-rate-dialog
            [year]="year()"
            [person]="person()"
            [business]="business()"
            [rates]="rates()!"
            [(open)]="rating"
            (saved)="changed.emit()"
          />
        }
        <ui-details [label]="'tax.whatIs' | transloco: { name: name() }">
          <p>{{ long() }}</p>
          <p>{{ 'tax.dayCounts' | transloco }}</p>
        </ui-details>
      }
    </ui-card>
    @if (canWrite()) {
      <app-paid-dialog [account]="editing()" [year]="year()" [(open)]="editOpen" (saved)="changed.emit()" />
    }
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px 16px;
      margin-bottom: 8px;
    }
    .paid {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 2px 8px;
      margin: 0;
    }
    .paid strong {
      font-size: var(--type-xl);
    }
    .pct {
      font-weight: 500;
    }
    p {
      margin: 10px 0 0;
    }
    .over {
      color: var(--err);
      font-weight: 500;
    }
    .accounts {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 14px 0 0;
      padding: 12px 0 0;
      border-top: 1px solid var(--line);
      list-style: none;
    }
    .accounts .meta {
      margin-left: 6px;
    }
    .accounts li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 4px 12px;
    }
  `,
})
export class LimitCard {
  readonly kind = input.required<'ike' | 'ikze'>();
  readonly person = input.required<ReliefPerson>();
  readonly year = input.required<number>();
  /** The sign of the rule of payments to an IKE or IKZE stands in this card. */
  readonly sign = input(false);
  /** IKZE limit for someone running a business; null in years without it. */
  readonly business = input<number | null>(null);
  /** Tax rates of each form; only for IKZE. */
  readonly rates = input<Record<TaxForm, number[]>>();
  readonly changed = output();

  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  protected readonly editing = signal<ReliefAccount | null>(null);
  protected readonly editOpen = signal(false);
  protected readonly rating = signal(false);

  protected readonly name = computed(() => NAMES[this.kind()]);
  protected readonly long = computed(() => ABOUT[this.kind()]);
  protected readonly limit = computed<Limit | null>(() => this.person()[this.kind()]);
  protected readonly noRelief = computed(
    () => this.kind() === 'ikze' && this.person().settings.form === 'card',
  );
  protected readonly ikze = computed<IkzeLimit | null>(() =>
    this.kind() === 'ikze' ? this.person().ikze : null,
  );
  protected readonly heading = computed(() => `${this.name()} ${this.year()}`);
  protected readonly bars = computed(() => bar(this.limit()!));
  protected readonly now = computed(() => status(this.limit()!));

  protected pct(share: number) {
    return tr('tax.shareOfLimit', { share: Math.floor(share * 100) });
  }

  protected origin(a: ReliefAccount) {
    return a.stated === null
      ? tr('tax.fromOperations')
      : tr('tax.typedByHand', { counted: money(a.counted) });
  }

  protected edit(a: ReliefAccount) {
    this.editing.set(a);
    this.editOpen.set(true);
  }
}
