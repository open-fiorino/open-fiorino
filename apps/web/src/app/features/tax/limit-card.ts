import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '../../core/auth';
import {
  Card,
  Details,
  Field,
  Meter,
  money,
  MoneyPipe,
  type Option,
  Pill,
  QuantityPipe,
  Segmented,
  UiInput,
  Button,
} from '../../ui';
import { PaidDialog } from './paid-dialog';
import {
  bar,
  type IkzeLimit,
  type Limit,
  planChoices,
  type ReliefAccount,
  type ReliefPerson,
  status,
  type TaxForm,
} from './relief-model';
import { IkzeSettings } from './ikze-settings';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const NAMES = { ike: 'IKE', ikze: 'IKZE' } as const;
const LONG = {
  ike: tr('tax.ikeText'),
  ikze: tr('tax.ikzeText'),
} as const;

/** One IKE or IKZE limit of a person in a year: paid, left or over, and a planned deposit as a preview. */
@Component({
  selector: 'app-limit-card',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    Details,
    Field,
    FormsModule,
    IkzeSettings,
    Meter,
    MoneyPipe,
    PaidDialog,
    Pill,
    QuantityPipe,
    Segmented,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="heading()" [attr.data-testid]="kind() + '-' + person().id">
      @if (limit(); as l) {
        @if (l.accounts.length) {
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
          @if (choices().length) {
            <div class="plan">
              <ui-field
                [label]="'tax.plannedDeposit' | transloco"
                [suffix]="'common.currency' | transloco"
                [hint]="'tax.previewOnly' | transloco"
              >
                <input
                  uiInput
                  type="number"
                  [name]="kind() + '-plan'"
                  min="0"
                  step="0.01"
                  inputmode="decimal"
                  [ngModel]="plan() || null"
                  (ngModelChange)="plan.set($event ?? 0)"
                />
              </ui-field>
              <ui-segmented
                [label]="'tax.quickPick' | transloco"
                [options]="choices()"
                [value]="plan()"
                (valueChange)="plan.set($event)"
              />
              @if (plan() > 0) {
                <p [class.over]="after().over" aria-live="polite" data-testid="plan-status">
                  {{ after().text }}
                </p>
              }
            </div>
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
        } @else {
          <p>
            {{ 'tax.limitIn' | transloco: { year: year() } }}
            <strong class="num nowrap">{{ l.limit | money }}</strong>.
            @if (noRelief()) {
              {{ 'tax.cardNoRelief' | transloco }}
            } @else if (ikze(); as z) {
              {{ 'tax.fullDepositWould' | transloco }}
              <strong class="num nowrap">{{ z.fullBenefit | money }}</strong>
              {{ 'tax.atRate' | transloco: { rate: (person().settings.rate | qty) } }}
            }
          </p>
          <p class="meta">
            {{
              'tax.depositsFrom'
                | transloco: { name: name(), more: canWrite() ? ('tax.depositsHint' | transloco) : '' }
            }}
          </p>
        }
        @if (kind() === 'ikze' && person().me && canWrite()) {
          <app-ikze-settings
            [year]="year()"
            [person]="person()"
            [business]="business()"
            [rates]="rates()!"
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
    .plan {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 14px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
    .plan p {
      margin: 0;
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
  /** IKZE limit for someone running a business; null in years without it. */
  readonly business = input<number | null>(null);
  /** Tax rates of each form; only for IKZE. */
  readonly rates = input<Record<TaxForm, number[]>>();
  readonly changed = output();

  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly plan = signal(0);
  protected readonly editing = signal<ReliefAccount | null>(null);
  protected readonly editOpen = signal(false);

  protected readonly name = computed(() => NAMES[this.kind()]);
  protected readonly long = computed(() => LONG[this.kind()]);
  protected readonly limit = computed<Limit | null>(() => this.person()[this.kind()]);
  protected readonly noRelief = computed(
    () => this.kind() === 'ikze' && this.person().settings.form === 'card',
  );
  protected readonly ikze = computed<IkzeLimit | null>(() =>
    this.kind() === 'ikze' ? this.person().ikze : null,
  );
  protected readonly heading = computed(() => {
    const l = this.limit();
    const who = this.person().me ? tr('tax.youHaveNo') : tr('tax.personHasNo', { name: this.person().name });
    if (l && !l.accounts.length) return tr('tax.noAccountYet', { who, name: this.name() });
    return `${this.name()} ${this.year()}`;
  });
  protected readonly bars = computed(() => bar(this.limit()!, this.plan()));
  protected readonly now = computed(() => status(this.limit()!));
  protected readonly after = computed(() => status(this.limit()!, this.plan()));
  protected readonly choices = computed<Option<number>[]>(() => {
    const left = this.limit()?.left ?? 0;
    const picks = planChoices(left);
    if (!picks.length) return [];
    return [
      { value: 0, label: tr('tax.noDeposit') },
      ...picks.map((v, i) => ({
        value: v,
        label:
          i === picks.length - 1
            ? tr('tax.restIs', { amount: money(v, { digits: v % 1 ? 2 : 0 }) })
            : money(v, { digits: 0 }),
      })),
    ];
  });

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
