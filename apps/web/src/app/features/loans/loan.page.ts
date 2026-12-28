import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { urlState } from '../../core/url-state';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Sort,
  Actions,
  BarChart,
  BigNumber,
  type BigNumberPill,
  Button,
  Card,
  type ChartMarker,
  day,
  DayPipe,
  Details,
  Field,
  Form,
  Icon,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  month,
  Notice,
  percent,
  Pill,
  plural,
  quantity,
  QuantityPipe,
  Skeleton,
  type Option,
  Segmented,
  Stat,
  SortHead,
  Table,
  TimeChart,
  UiInput,
  UiNumber,
  Stats,
  Scene,
} from '../../ui';
import { AnnexCalculator } from './annex-calculator';
import { LoanEventDialog } from './event-dialog';
import {
  activeLoans,
  type LoanSummary,
  capitalFrom,
  type LoanDetails,
  type LoanEvent,
  PAYMENT_STATES,
  costText,
  payerText,
  paymentText,
  rateGap,
  ratePeriods,
  referenceIn,
  rateText,
  yearBars,
} from './model';
import { OverpaymentCalculator } from './overpayment-calculator';
import { BankCompare } from './bank-compare';
import { ScheduleTable } from './schedule-table';
import { RemoveDialog } from '../removal/removal';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

type LoanView = '' | 'schedule' | 'calculators' | 'terms';
const VIEWS: { value: LoanView; label: string }[] = [
  { value: '', label: tr('loans.overview') },
  { value: 'schedule', label: tr('loans.schedule') },
  { value: 'calculators', label: tr('loans.calculators') },
  { value: 'terms', label: tr('loans.contractAndChanges') },
];

@Component({
  selector: 'app-loan-page',
  imports: [
    Scene,
    Failure,
    Header,
    HeaderAction,
    SortHead,
    TranslocoPipe,
    Stats,
    Actions,
    AnnexCalculator,
    BankCompare,
    BarChart,
    BigNumber,
    Button,
    Card,
    DayPipe,
    Details,
    Field,
    Form,
    FormsModule,
    Icon,
    Legend,
    LoanEventDialog,
    MoneyPipe,
    Notice,
    OverpaymentCalculator,
    Pill,
    QuantityPipe,
    RemoveDialog,
    RouterLink,
    ScheduleTable,
    Skeleton,
    Segmented,
    Stat,
    Table,
    TimeChart,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="d()?.loan?.name ?? ('common.loan' | transloco)" [views]="views()">
        @if (d()?.loan?.canChange) {
          <a
            appMore
            icon="edit"
            [label]="'loans.edit' | transloco"
            [routerLink]="['/loans', id(), 'edit']"
          ></a>
        }
        @if (d()?.loan?.canChange) {
          <button
            appMain
            icon="plus"
            [label]="'loans.addEvent' | transloco"
            type="button"
            (click)="addKind.set('overpayment'); adding.set(true)"
          ></button>
        }
        @if (d()?.loan?.canChange) {
          <button
            appMore
            icon="trash"
            [label]="'loans.removeLoan' | transloco"
            type="button"
            (click)="removing.set(true)"
          ></button>
        }
      </app-header>
      @if (data.error()) {
        <app-failure [of]="data" />
      }
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (d(); as d) {
        @if (d.unrecorded; as u) {
          @if (view() === '' || view() === 'terms') {
            <ui-notice data-testid="reference-moved">
              <div class="moved">
                <span>{{
                  'loans.referenceMoved'
                    | transloco: { day: (u.since | day), from: (u.from | qty), to: (u.to | qty) }
                }}</span>
                @if (d.loan.canChange) {
                  <button uiButton="secondary" [small]="true" type="button" (click)="recordRate()">
                    {{ 'loans.recordRate' | transloco }}
                  </button>
                }
              </div>
            </ui-notice>
          }
        }
        @switch (view()) {
          @case ('') {
            <ui-card [heading]="paidOff() ? ('loans.paidOffTitle' | transloco) : ''" [lead]="paidOffLead()">
              @if (paidOff()) {
                <ui-scene name="loanPaid" [size]="120" />
              } @else {
                <ui-big-number
                  [label]="'loans.leftTodayHead' | transloco"
                  [amount]="d.status.balance | money"
                  [pill]="paidPill()"
                  [note]="ends()"
                  [corner]="true"
                />
              }
              <ui-stats>
                <ui-stat
                  [label]="'loans.installments' | transloco"
                  [note]="'loans.leftInline' | transloco: { left: left() }"
                  >{{
                    'loans.paidOf' | transloco: { paidCount: d.status.paidCount, length: d.schedule.length }
                  }}</ui-stat
                >
                @if (d.status.last; as last) {
                  <ui-stat
                    [label]="'loans.lastInstallment' | transloco"
                    [note]="
                      'loans.lastInstallmentNote' | transloco: { payment: (last.payment | money), n: last.n }
                    "
                    >{{ last.date | day }}</ui-stat
                  >
                }
                <ui-stat
                  [label]="'loans.interestToEnd' | transloco"
                  [note]="'loans.ifNothingChanges' | transloco"
                  >{{ d.status.interestLeft | money }}</ui-stat
                >
              </ui-stats>

              @if (d.status.current; as c) {
                <div class="split">
                  <p>
                    <strong>{{
                      'loans.interestShareOn'
                        | transloco: { date: (c.date | day), interest: share(c.interest, c.payment) }
                    }}</strong>
                  </p>
                  <div class="bar" aria-hidden="true">
                    <i class="interest" [style.flex-grow]="c.interest"></i>
                    <i class="principal" [style.flex-grow]="c.principal"></i>
                  </div>
                  <ui-stats>
                    <ui-stat [label]="'common.interest' | transloco"
                      ><span class="dot interest"></span>{{ c.interest | money }}</ui-stat
                    >
                    <ui-stat [label]="'loans.principal' | transloco"
                      ><span class="dot principal"></span>{{ c.principal | money }}</ui-stat
                    >
                    <ui-stat
                      [label]="'loans.installment' | transloco"
                      [note]="'loans.rateIs' | transloco: { rate: (c.rate | qty) }"
                      >{{ c.payment | money }}</ui-stat
                    >
                  </ui-stats>
                </div>
              }

              @if (d.installment; as p) {
                <div class="due">
                  <p>
                    <ui-pill [kind]="states[p.state].kind">{{ states[p.state].label }}</ui-pill>
                    <span>{{ paymentText(p) }}</span>
                  </p>
                  <p class="meta">
                    {{
                      'loans.installmentParts'
                        | transloco
                          : {
                              payment: (p.payment | money),
                              principal: (p.principal | money),
                              interest: (p.interest | money),
                            }
                    }}
                    @if (p.tx; as t) {
                      {{
                        'loans.fromStatement' | transloco: { amount: (-t.amount | money), account: t.account }
                      }}
                    }
                    @if (p.pinned) {
                      {{ 'loans.pointedByHand' | transloco }}
                    }
                  </p>
                </div>
              }

              <div class="paid">
                <ui-stat [label]="'loans.principalPaid' | transloco" [note]="paidNote()">{{
                  d.status.paidPrincipal | money
                }}</ui-stat>
                <ui-stat [label]="'loans.interestPaid' | transloco">{{
                  d.status.paidInterest | money
                }}</ui-stat>
              </div>
            </ui-card>

            <ui-card [heading]="'loans.loanBalance' | transloco" [lead]="chartLead()">
              <ui-time-chart
                [label]="'loans.balanceByMonth' | transloco"
                [name]="'loans.toPayInline' | transloco"
                [neutral]="true"
                [dates]="dates()"
                [values]="balance()"
                [reference]="baseline()"
                [referenceName]="'loans.withoutOverpayments' | transloco"
                [markers]="markers()"
                [forecastFrom]="d.today"
                [format]="plain"
                [height]="280"
              />
              <ui-legend [items]="legend()" />
            </ui-card>
          }
          @case ('schedule') {
            <ui-card [heading]="'loans.yearlyChart' | transloco" [lead]="crossing()">
              <ui-bar-chart
                [label]="'loans.yearlyChartOverpaid' | transloco"
                [valueName]="'loans.totalInline' | transloco"
                [bars]="years()"
                [format]="plain"
                [height]="240"
              />
              <ui-legend [items]="yearLegend()" />
            </ui-card>

            <ui-card [heading]="'loans.scheduleByYear' | transloco">
              <app-schedule-table [rows]="d.schedule" [today]="d.today" />
              <ui-details [label]="'common.howWeCount' | transloco">
                <p>
                  {{ 'loans.interestExplained' | transloco }}
                </p>
                <p>
                  {{ 'loans.rateExplained' | transloco }}
                </p>
                <p>
                  {{ 'loans.graceExplained' | transloco }}
                </p>
                <p>{{ 'loans.bankDiffers' | transloco }}</p>
              </ui-details>
            </ui-card>
            <app-bank-compare
              [loanId]="d.loan.id"
              [schedule]="d.schedule"
              [kept]="d.history"
              [links]="d.links"
              [canChange]="d.loan.canChange"
              [canUpload]="d.loan.canUpload"
              (changed)="data.reload()"
            />
          }
          @case ('calculators') {
            @if (d.status.leftCount) {
              <p class="meta">
                {{ 'loans.nothingSaved' | transloco }}
                @if (several()) {
                  {{ 'loans.oneLoanOnly' | transloco }}
                  <a routerLink="/loans/plan">{{ 'loans.payoffPlanOfAll' | transloco }}</a>
                }
              </p>
              <ui-segmented
                [label]="'loans.calculator' | transloco"
                [options]="tools()"
                [value]="tool()"
                (valueChange)="state.set({ view: 'calculators', tool: $event })"
              />
              @switch (tool()) {
                @case ('overpay') {
                  <ui-card [heading]="'loans.overpaymentCalculator' | transloco">
                    <app-overpayment-calculator
                      [loanId]="d.loan.id"
                      [today]="d.today"
                      [rate]="(d.status.next ?? d.status.current)?.rate ?? d.loan.rate"
                      [balance]="d.status.balance"
                      [payment]="(d.status.next ?? d.status.current)?.payment ?? 0"
                      [feePercent]="d.loan.feePercent"
                      [feeUntil]="d.loan.feeUntil"
                    />
                  </ui-card>
                }
                @case ('annex') {
                  <ui-card [heading]="'loans.annexCalculator' | transloco">
                    <app-annex-calculator [loanId]="d.loan.id" />
                  </ui-card>
                }
                @case ('average') {
                  @if (d.average; as a) {
                    <ui-card
                      [heading]="'loans.averageHeading' | transloco"
                      [lead]="'loans.averageLead' | transloco"
                      data-testid="average-rate"
                    >
                      <ui-stats>
                        <ui-stat [label]="'loans.averageYours' | transloco">{{ yours() | qty }}%</ui-stat>
                        <ui-stat
                          [label]="'loans.averageNew' | transloco"
                          [note]="longMonth(a.month) + (a.old ? ', ' + ('loans.averageOld' | transloco) : '')"
                          >{{ a.rate | qty }}%</ui-stat
                        >
                        <ui-stat [label]="'loans.averageGap' | transloco" [note]="gapNote(a.rate)">{{
                          gapText(a.rate)
                        }}</ui-stat>
                      </ui-stats>
                      <p class="meta">{{ 'loans.averageExplained' | transloco }}</p>
                    </ui-card>
                  }
                }
              }
            }
          }
          @case ('terms') {
            <ui-card [heading]="'loans.contract' | transloco">
              <dl class="terms">
                <div>
                  <dt>{{ 'loans.rate' | transloco }}</dt>
                  <dd>
                    {{ rateText(d.loan) }}<span class="meta">{{ rateNote() }}</span>
                  </dd>
                </div>
                @if (d.loan.signed; as signed) {
                  <div>
                    <dt>{{ 'loans.signed' | transloco }}</dt>
                    <dd>{{ signed | day }}</dd>
                  </div>
                }
                @if (d.loan.payouts.length) {
                  <div>
                    <dt>{{ 'loans.payouts' | transloco }}</dt>
                    @for (p of d.loan.payouts; track $index) {
                      <dd>
                        {{ p.amount | money
                        }}<span class="meta"
                          >{{ p.date | day }}
                          @if (p.date > d.today) {
                            ({{ 'loans.payoutPlanned' | transloco }})
                          }
                        </span>
                      </dd>
                    }
                  </div>
                }
                @if (d.loan.costs.length) {
                  <div>
                    <dt>{{ 'loans.costs' | transloco }}</dt>
                    @for (c of d.loan.costs; track $index) {
                      <dd>
                        {{ c.amount | money }}<span class="meta">{{ costText(c) }}</span>
                      </dd>
                    }
                  </div>
                }
                @if (d.loan.grace) {
                  <div>
                    <dt>{{ 'loans.grace' | transloco }}</dt>
                    <dd>{{ 'loans.graceMonths' | transloco: { grace: months(d.loan.grace) } }}</dd>
                  </div>
                }
                @if (d.loan.feePercent) {
                  <div>
                    <dt>{{ 'loans.overpaymentFee' | transloco }}</dt>
                    <dd>{{ feeText() }}</dd>
                  </div>
                }
                @if (payerText(d.loan); as who) {
                  <div>
                    <dt>{{ 'loans.whoPays' | transloco }}</dt>
                    <dd>{{ who }}</dd>
                  </div>
                }
                @if (d.loan.accountName; as account) {
                  <div>
                    <dt>{{ 'loans.installmentAccount' | transloco }}</dt>
                    <dd>
                      {{ account
                      }}<span class="meta">{{
                        'loans.collectedOn' | transloco: { dueDay: d.loan.dueDay ?? dayOf(d.loan.firstDue) }
                      }}</span>
                    </dd>
                  </div>
                }
                @if (d.loan.homeValue; as home) {
                  <div>
                    <dt>{{ 'loans.homeValue' | transloco }}</dt>
                    <dd>
                      {{ home | money
                      }}<span class="meta">{{
                        'loans.afterDebt' | transloco: { home: plain(home - d.status.balance) }
                      }}</span>
                    </dd>
                  </div>
                }
              </dl>
              @if (d.forecast; as f) {
                <form [uiForm]="assume" (submitted)="saveForecast()" class="assume">
                  <p>
                    <strong>{{ 'loans.forecastAssumption' | transloco }}</strong>
                    {{
                      'loans.forecastText'
                        | transloco
                          : {
                              from: (f.from | day),
                              indexName: d.loan.indexName || ('loans.indexWord' | transloco),
                              indexRate: (d.loan.indexRate | qty),
                              margin: (d.loan.margin | qty),
                              rate: (f.rate | qty),
                            }
                    }}
                  </p>
                  @if (d.loan.canChange) {
                    <div class="row">
                      <ui-field [label]="'loans.indexRate' | transloco" suffix="%">
                        <input
                          uiInput
                          uiNumber
                          name="indexRate"
                          min="-10"
                          max="100"
                          step="0.01"
                          inputmode="decimal"
                          required
                          [(ngModel)]="indexRate"
                        />
                      </ui-field>
                      <ui-actions
                        ><button uiButton="secondary" [busy]="assume.busy()">
                          {{ 'loans.changeForecast' | transloco }}
                        </button></ui-actions
                      >
                    </div>
                  }
                </form>
              }
              @if (d.loan.homeValue) {
                <p class="meta">
                  {{ 'loans.homeCounted' | transloco }}
                  <a routerLink="/things">{{ 'loans.homeOpen' | transloco }}</a>
                </p>
              } @else if (d.loan.canChange) {
                <p class="meta">
                  <a routerLink="/things/new" [queryParams]="{ loan: d.loan.id }">{{
                    'loans.homeAdd' | transloco
                  }}</a>
                </p>
              }
            </ui-card>

            <ui-card [heading]="'loans.events' | transloco">
              @if (d.events.length) {
                <ui-table>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col" [uiSort]="eventSort" key="date" down>
                          {{ 'loans.when' | transloco }}
                        </th>
                        <th scope="col" [uiSort]="eventSort" key="type">{{ 'loans.what' | transloco }}</th>
                        <th scope="col" class="right">{{ 'loans.amountOrRate' | transloco }}</th>
                        <th scope="col">{{ 'loans.effect' | transloco }}</th>
                        <th scope="col">
                          <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (e of eventSort.rows(d.events); track e.id) {
                        <tr>
                          <th scope="row" class="lead">{{ e.date | day }}</th>
                          <td [attr.data-label]="'loans.what' | transloco">{{ what(e) }}</td>
                          <td class="right" [attr.data-label]="'loans.amountOrRate' | transloco">
                            {{ e.type === 'rate' ? (e.rate | qty) + '%' : (e.amount | money) }}
                          </td>
                          <td [attr.data-label]="'loans.effect' | transloco">{{ effect(e) }}</td>
                          <td class="right actions">
                            @if (d.loan.canChange) {
                              <button
                                uiButton="link"
                                [small]="true"
                                type="button"
                                [attr.aria-label]="
                                  'loans.removeEvent' | transloco: { e: what(e), date: day(e.date) }
                                "
                                (click)="removeEvent(e)"
                              >
                                <ui-icon name="trash" [size]="16" />{{ 'common.remove' | transloco }}
                              </button>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </ui-table>
              } @else {
                <p class="meta">
                  {{
                    'loans.noEvents'
                      | transloco: { more: d.loan.canChange ? ('loans.noEventsHint' | transloco) : '' }
                  }}
                </p>
              }
            </ui-card>

            <ui-card [heading]="'loans.rateHistory' | transloco">
              <ui-table>
                <table>
                  <thead>
                    <tr>
                      <th scope="col" [uiSort]="rateSort" key="from">{{ 'common.from' | transloco }}</th>
                      <th scope="col" [uiSort]="rateSort" key="to">{{ 'common.to' | transloco }}</th>
                      <th scope="col" class="right" [uiSort]="rateSort" key="rate">
                        {{ 'loans.rateShort' | transloco }}
                      </th>
                      <th scope="col" class="right" [uiSort]="rateSort" key="min">
                        {{ 'loans.installment' | transloco }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of rateSort.rows(periods()); track p.from) {
                      <tr>
                        <th scope="row" class="lead">
                          {{ p.from | day }}
                          @if (p.from > d.today) {
                            <span class="sub">{{ 'loans.forecastWord' | transloco }}</span>
                          } @else if (p.to > d.today) {
                            <span class="sub">{{ 'loans.currentRateForecast' | transloco }}</span>
                          }
                        </th>
                        <td [attr.data-label]="'common.to' | transloco">{{ p.to | day }}</td>
                        <td class="right" [attr.data-label]="'loans.rateShort' | transloco">
                          {{ p.rate | qty }}%
                          @if (p.from <= d.today && referenceIn(d.reference, p); as nbp) {
                            <span class="sub nowrap">{{
                              'loans.referenceRate' | transloco: { rate: nbp }
                            }}</span>
                          }
                        </td>
                        <td class="right" [attr.data-label]="'loans.installment' | transloco">
                          {{ p.min === p.max ? (p.min | money) : (p.min | money) + ' – ' + (p.max | money) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </ui-table>
              @if (d.reference.length) {
                <p class="meta">{{ 'loans.referenceSource' | transloco }}</p>
              }
            </ui-card>
          }
        }
        @if (d.loan.canChange) {
          <app-loan-event-dialog
            [loanId]="d.loan.id"
            [(open)]="adding"
            [start]="addKind()"
            (saved)="data.reload()"
          />
          <app-remove-dialog
            [thing]="{ kind: 'loan', id: d.loan.id, name: d.loan.name }"
            [(open)]="removing"
            (removed)="router.navigate(['/loans'])"
          />
        }
      } @else if (!data.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>
  `,
  styles: `
    .moved {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 20px;
    }
    .moved span {
      flex: 1 1 260px;
    }
    .paid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(max(150px, 9rem), 100%), 1fr));
      gap: 16px 22px;
    }
    .split,
    .paid {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .paid {
      display: grid;
    }
    .bar {
      display: flex;
      height: 12px;
      overflow: hidden;
      border-radius: var(--round);
      background: var(--sunk);
    }
    .bar i {
      flex-basis: 0;
    }
    .interest {
      background: color-mix(in srgb, var(--accent-2) 42%, #fff);
    }
    .principal {
      background: var(--accent);
    }
    .terms {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
      gap: 14px 22px;
      margin: 0;
    }
    .terms dt {
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .terms dd {
      display: flex;
      flex-direction: column;
      margin: 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .terms dd .meta {
      font-weight: 400;
    }
    .assume {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .assume p {
      margin: 0;
    }
    .assume .row {
      align-items: flex-start;
    }
    .assume ui-field {
      flex: 1 1 200px;
      max-width: 260px;
    }
    .due {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .due p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .due ui-pill {
      margin-right: 8px;
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      margin-right: 8px;
      border-radius: 3px;
    }
  `,
})
export class LoanPage {
  protected readonly eventSort = new Sort('date');
  protected readonly rateSort = new Sort('from');
  protected readonly referenceIn = referenceIn;
  protected readonly longMonth = longMonth;
  /** What the window of a change opens on. */
  protected readonly addKind = signal<'overpayment' | 'rate'>('overpayment');
  protected recordRate() {
    this.addKind.set('rate');
    this.adding.set(true);
  }
  /** The rate of the next installment. */
  protected readonly yours = computed(() => {
    const d = this.d()!;
    return (d.status.next ?? d.status.current)?.rate ?? d.loan.rate;
  });
  protected gapText(average: number) {
    const gap = rateGap(this.yours(), average);
    return tr('loans.averagePoints', {
      gap: `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${quantity(Math.abs(gap))}`,
    });
  }
  protected gapNote(average: number) {
    const gap = rateGap(this.yours(), average);
    return gap ? tr(gap > 0 ? 'loans.averageAbove' : 'loans.averageBelow') : '';
  }
  private readonly api = inject(Api);
  protected readonly router = inject(Router);
  readonly id = input.required<string>();

  protected readonly paidOff = computed(() => this.d()?.status.leftCount === 0);
  /** Nothing is left to try out on a loan paid off. */
  protected readonly views = computed(() =>
    VIEWS.filter((v) => v.value !== 'calculators' || !this.paidOff()).map((v) => ({
      path: `/loans/${this.id()}`,
      label: v.label,
      query: { view: v.value || null },
    })),
  );
  private readonly loans = get<LoanSummary[]>(() =>
    this.view() === 'calculators' ? { url: 'loans' } : undefined,
  );
  /** With more loans there is a plan for all of them. */
  protected readonly several = computed(() => this.loans.hasValue() && activeLoans(this.loans.value()) > 1);
  protected readonly state = urlState<{ view: string; tool: string }>({ view: '', tool: 'overpay' });
  protected readonly view = computed(() => VIEWS.find((v) => v.value === this.state().view)?.value ?? '');
  /** One calculator at a time; the average rate is there once it is known. */
  protected readonly tools = computed<Option<string>[]>(() => [
    { value: 'overpay', label: tr('loans.toolOverpay') },
    { value: 'annex', label: tr('loans.toolAnnex') },
    ...(this.d()?.average ? [{ value: 'average', label: tr('loans.toolAverage') }] : []),
  ]);
  protected readonly tool = computed(
    () => this.tools().find((t) => t.value === this.state().tool)?.value ?? 'overpay',
  );
  protected readonly errorText = errorText;
  protected readonly day = day;
  protected readonly rateText = rateText;
  protected readonly payerText = payerText;
  protected readonly costText = costText;
  protected readonly paymentText = paymentText;
  protected readonly states = PAYMENT_STATES;
  protected readonly dayOf = (iso: string) => Number(iso.slice(8, 10));
  protected readonly months = (n: number) => plural(n, 'common.monthCount');
  protected readonly assume = new Submit();
  protected readonly indexRate = signal<number | null>(null);
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly adding = signal(false);
  protected readonly removing = signal(false);
  protected readonly error = signal('');

  protected readonly data = get<LoanDetails>(() => ({ url: `loans/${this.id()}` }));
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));

  constructor() {
    // Overpayments shared a view with the calculators once.
    effect(() => {
      const { view } = this.state();
      if (view === 'overpayments') this.state.set({ view: 'calculators', tool: 'overpay' });
      else if (view === 'calculators' && this.paidOff()) this.state.set({ view: 'terms', tool: 'overpay' });
    });
    effect(() => this.indexRate.set(this.d()?.loan.indexRate ?? null));
  }

  protected readonly rateNote = computed(() => {
    const d = this.d();
    const now = d && (d.status.next ?? d.status.current);
    return now ? tr('loans.nearestRate', { rate: quantity(now.rate) }) : '';
  });
  protected readonly feeText = computed(() => {
    const l = this.d()?.loan;
    if (!l?.feePercent) return '';
    return `${quantity(l.feePercent)}%${l.feeUntil ? tr('loans.feeUntilDay', { feeUntil: day(l.feeUntil) }) : tr('loans.feeWholeLoan')}`;
  });

  protected readonly left = computed(() =>
    plural(this.d()?.status.leftCount ?? 0, 'loans.installmentCountOf'),
  );
  protected readonly paidPill = computed<BigNumberPill | null>(() => {
    const d = this.d();
    if (!d?.loan.amount) return null;
    const paid = percent(d.status.paidPrincipal / d.loan.amount, { digits: 0 });
    return { kind: 'neutral', label: tr('loans.paidShare', { paid }) };
  });
  protected readonly ends = computed(() => {
    const end = this.d()?.status.last?.date;
    return end ? tr('loans.endsIn', { end: month(end) }) : '';
  });
  protected readonly paidOffLead = computed(() => {
    const end = this.d()?.status.last?.date;
    return this.paidOff() && end ? tr('loans.lastInstallmentOn', { end: day(end) }) : '';
  });
  protected readonly paidNote = computed(() => {
    const o = this.d()?.status.paidOverpayments ?? 0;
    return o ? tr('loans.ofWhichOverpaid', { o: money(o) }) : tr('loans.inInstallments');
  });

  /** Both lines share one time axis, as long as the longer of the two. */
  private readonly lines = computed(() => {
    const d = this.d();
    if (!d) return { dates: [], balance: [], baseline: null };
    const w = d.withoutOverpayments;
    const dates = w && w.dates.length > d.schedule.length ? w.dates : d.schedule.map((r) => r.date);
    const start = d.loan.payouts.length ? d.schedule[0]!.balance + d.schedule[0]!.principal : d.loan.amount;
    return {
      dates: [d.loan.firstDue, ...dates],
      balance: [start, ...dates.map((_, i) => d.schedule[i]?.balance ?? 0)],
      baseline: w ? [start, ...dates.map((_, i) => w.balance[i] ?? 0)] : null,
    };
  });
  protected readonly dates = computed(() => this.lines().dates);
  protected readonly balance = computed(() => this.lines().balance);
  protected readonly legend = computed<LegendItem[]>(() => {
    const events = this.d()?.events ?? [];
    const d = this.d();
    const ahead = !!d && this.dates().some((x) => x > d.today);
    return [
      { kind: 'line', label: ahead ? tr('loans.legendBalance') : tr('loans.leftToPay') },
      ...(ahead ? [{ kind: 'dotted' as const, label: tr('loans.legendForecast') }] : []),
      ...(this.baseline() ? [{ kind: 'dash' as const, label: tr('loans.legendWithout') }] : []),
      ...(events.some((e) => e.type === 'overpayment')
        ? [{ kind: 'in' as const, label: tr('loans.overpayment') }]
        : []),
      ...(events.some((e) => e.type !== 'overpayment')
        ? [{ kind: 'out' as const, label: tr('loans.eventMark') }]
        : []),
    ];
  });
  protected readonly baseline = computed(() => this.lines().baseline);
  protected readonly years = computed(() => {
    const d = this.d();
    return d ? yearBars(d.schedule, d.today) : [];
  });
  protected readonly yearLegend = computed<LegendItem[]>(() => {
    const d = this.d();
    return [
      { kind: 'bar', label: tr('loans.principalInInstallments') },
      ...(d?.schedule.some((r) => r.overpayment)
        ? [{ kind: 'soft' as const, label: tr('loans.overpayments') }]
        : []),
      { kind: 'muted', label: tr('common.interest') },
      ...(this.years().some((y) => y.faded)
        ? [{ kind: 'faded' as const, label: tr('loans.legendForecast') }]
        : []),
    ];
  });
  protected readonly crossing = computed(() => {
    const d = this.d();
    const r = d && capitalFrom(d.schedule);
    if (!d || !r) return tr('loans.yearlyLead');
    return r.date <= d.today
      ? tr('loans.principalWonSince', { date: day(r.date) })
      : tr('loans.principalWinsFrom', { date: day(r.date) });
  });
  protected readonly periods = computed(() => ratePeriods(this.d()?.schedule ?? []));
  protected readonly chartLead = computed(() => {
    const d = this.d();
    const w = d?.withoutOverpayments;
    if (!d || !w) return tr('loans.balanceLead');
    const fewer = w.totals.count - d.totals.count;
    const saved = w.totals.interest - d.totals.interest;
    return tr('loans.overpaymentsSaved', {
      count: plural(fewer, 'loans.installmentsAccusative'),
      saved: money(saved),
    });
  });
  protected readonly markers = computed<ChartMarker[]>(() =>
    (this.d()?.events ?? []).map((e) => ({
      date: e.date,
      kind: e.type === 'overpayment' ? 'in' : 'out',
      text:
        e.type === 'overpayment'
          ? tr('loans.overpaymentOf', { amount: money(e.amount!) })
          : e.type === 'balance'
            ? tr('loans.bankBalanceOf', { amount: money(e.amount!) })
            : tr('loans.rateOf', { rate: quantity(e.rate!) }),
    })),
  );

  protected share(part: number, whole: number) {
    return whole ? percent(part / whole, { digits: 0 }) : '0%';
  }

  protected effect(e: LoanEvent) {
    const r = e.result;
    if (!r) return '–';
    const saved = tr('loans.lessInterest', { savedInterest: money(r.savedInterest) });
    if (e.effect === 'lower' && r.lowerPayment > 0)
      return tr('loans.lowerInstallment', { lowerPayment: money(r.lowerPayment), saved });
    if (r.fewerMonths > 0)
      return tr('loans.fewerInstallments', {
        count: plural(r.fewerMonths, 'loans.installmentCountOf'),
        saved,
      });
    return saved;
  }

  protected what(e: LoanEvent) {
    if (e.type === 'rate') return tr('loans.rateChange');
    if (e.type === 'balance') return tr('loans.bankBalance');
    return e.effect === 'shorter' ? tr('loans.overpaymentShorter') : tr('loans.overpaymentLower');
  }

  protected async saveForecast() {
    const d = this.d();
    if (!d) return;
    const { id, ...loan } = d.loan;
    if (await this.assume.run(() => this.api.put(`loans/${id}`, { ...loan, indexRate: this.indexRate() }))) {
      this.data.reload();
    }
  }

  protected async removeEvent(e: LoanEvent) {
    this.error.set('');
    try {
      await this.api.delete(`loans/${this.id()}/events/${e.id}`);
      this.data.reload();
    } catch (x) {
      this.error.set(errorText(x));
    }
  }
}
