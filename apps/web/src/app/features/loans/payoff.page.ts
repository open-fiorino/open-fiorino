import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get, latest } from '../../core/api';
import { debounce } from '../../core/debounce';
import { urlState } from '../../core/url-state';
import { LOAN_VIEWS } from '../../shell/nav';
import {
  sumOf,
  Sort,
  Button,
  Card,
  capital,
  Details,
  Empty,
  Field,
  Legend,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  QuantityPipe,
  Segmented,
  Skeleton,
  Stat,
  Stats,
  SortHead,
  Table,
  TimeChart,
  UiInput,
  UiNumber,
  span,
} from '../../ui';
import { ending, gain, lines, type Order, ORDERS, type Payoff } from './payoff-model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Header } from '../../shell/header';

/** All loans together: when the last one ends and what some extra money a month would change. */
@Component({
  selector: 'app-payoff-page',
  imports: [
    Failure,
    Header,
    SortHead,
    TranslocoPipe,
    Button,
    Card,
    Details,
    Empty,
    Field,
    FormsModule,
    Legend,
    MoneyPipe,
    Notice,
    QuantityPipe,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    Stats,
    Table,
    TimeChart,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-header
      [heading]="'loans.heading' | transloco"
      [views]="(d()?.loans?.length ?? 0) > 1 ? views : []"
    />
    @if (data.error()) {
      <app-failure [of]="data" />
    }
    @if (d(); as d) {
      @if (d.skipped) {
        <ui-notice kind="info">{{ 'loans.payoffSkipped' | transloco: { count: d.skipped } }}</ui-notice>
      }
      @if (d.loans.length > 1) {
        <ui-card [heading]="title()" [lead]="lead()">
          <div class="controls">
            <ui-field [label]="'loans.extraMonthly' | transloco" [suffix]="'common.currency' | transloco">
              <input
                uiInput
                uiNumber
                min="0"
                max="1000000"
                step="50"
                inputmode="numeric"
                [ngModel]="typed()"
                (ngModelChange)="typed.set($event === null ? '' : '' + $event)"
              />
            </ui-field>

            <ui-segmented
              [label]="'loans.payoffOrder' | transloco"
              [options]="orders"
              [value]="order()"
              (valueChange)="set({ order: $event })"
            />
          </div>

          <p class="meta">{{ orderText() }} {{ 'loans.installmentsPassOn' | transloco }}</p>

          <ui-time-chart
            [label]="'loans.payoffChart' | transloco"
            [name]="'loans.withPlanInline' | transloco"
            [neutral]="true"
            [dates]="chart().dates"
            [values]="chart().plan"
            [compare]="chart().now"
            [compareName]="'loans.onlyInstallmentsInline' | transloco"
            [format]="whole"
            [height]="280"
          />
          <ui-legend
            [items]="[
              { kind: 'line', label: ('loans.withPlan' | transloco) },
              { kind: 'dash', label: ('loans.onlyInstallments' | transloco) },
            ]"
          />
          <ui-stats class="ruled">
            <ui-stat [label]="'loans.leftTodayAll' | transloco">{{ total() | money }}</ui-stat>
            <ui-stat
              [label]="'loans.endWithPlan' | transloco"
              [note]="'loans.installmentsOnlyEnd' | transloco: { now: ending(d.now) }"
              >{{ capital(ending(plan())) }}</ui-stat
            >
            <ui-stat
              [label]="'loans.interestToEnd' | transloco"
              [note]="'loans.installmentsOnlyInterest' | transloco: { interest: whole(d.now.interest) }"
              >{{ plan().interest | money }}</ui-stat
            >
            @if (plan().fees) {
              <ui-stat [label]="'loans.fees' | transloco">{{ plan().fees | money }}</ui-stat>
            }
          </ui-stats>
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>
              {{ 'loans.payoffExplained' | transloco }}
            </p>
            <p>
              {{ 'loans.payoffMethods' | transloco }}
            </p>
          </ui-details>
        </ui-card>

        <ui-card [heading]="'loans.whenEachEnds' | transloco">
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="sort" key="name">{{ 'common.loan' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="rate">{{ 'loans.rate' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="payment">
                    {{ 'loans.installment' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="balance">
                    {{ 'loans.leftToPay' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="nowKey">
                    {{ 'loans.onlyInstallments' | transloco }}
                  </th>
                  <th scope="col" class="right" [uiSort]="sort" key="key">
                    {{ 'loans.withPlan' | transloco }}
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (l of sort.rows(rows()); track l.id) {
                  <tr>
                    <th scope="row" class="lead">
                      <a class="open" [routerLink]="['/loans', l.id]">{{ l.name }}</a>
                      <span class="sub phone-only">{{
                        'loans.loanLine'
                          | transloco
                            : {
                                balance: (l.balance | money),
                                rate: (l.rate | qty),
                                payment: (l.payment | money),
                              }
                      }}</span>
                    </th>
                    <td class="right" [attr.data-label]="'loans.rate' | transloco">{{ l.rate | qty }}%</td>
                    <td class="right" [attr.data-label]="'loans.installment' | transloco">
                      {{ l.payment | money }}
                    </td>
                    <td class="right" [attr.data-label]="'loans.leftToPay' | transloco">
                      {{ l.balance | money }}
                    </td>
                    <td class="right nowrap" [attr.data-label]="'loans.onlyInstallments' | transloco">
                      {{ l.now }}
                    </td>
                    <td class="right key nowrap">
                      <strong>{{ l.end }}</strong>
                    </td>
                  </tr>
                }
              </tbody>

              <tfoot>
                <tr>
                  <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                  <td></td>
                  <td class="right" [attr.data-label]="'loans.installment' | transloco">
                    {{ sum(d.loans, payment) | money: '' }}
                  </td>
                  <td class="right" [attr.data-label]="'loans.leftToPay' | transloco">
                    {{ sum(d.loans, balance) | money: '' }}
                  </td>
                  <td></td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </ui-table>
        </ui-card>

        <ui-card [heading]="'loans.comparison' | transloco">
          <ui-table class="compact">
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ 'loans.way' | transloco }}</th>
                  <th scope="col" class="right">{{ 'loans.end' | transloco }}</th>
                  <th scope="col" class="right">{{ 'loans.interestAndFees' | transloco }}</th>
                  <th scope="col" class="right">{{ 'loans.saving' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (c of comparison(); track c.name) {
                  <tr>
                    <th scope="row" class="lead">
                      {{ c.name
                      }}<span class="sub phone-only">{{ 'loans.endAt' | transloco: { end: c.end } }}</span>
                    </th>
                    <td class="right nowrap" [attr.data-label]="'loans.end' | transloco">{{ c.end }}</td>
                    <td class="right" [attr.data-label]="'loans.interestAndFees' | transloco">
                      {{ c.cost | money }}
                    </td>
                    <td class="right key nowrap">
                      <strong [class.up]="c.saved > 0">{{ c.saved | money }}</strong>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
        </ui-card>
      } @else if (!d.skipped && !d.loans.length) {
        <ui-card>
          <ui-empty
            small
            scene="loanPaid"
            [heading]="'loans.nothingToPay' | transloco"
            [text]="'loans.nothingToPayText' | transloco"
          >
            <a uiButton="secondary" routerLink="/loans">{{ 'loans.seeLoans' | transloco }}</a>
          </ui-empty>
        </ui-card>
      }
    } @else if (!data.error()) {
      <ui-card><ui-skeleton [block]="320" /></ui-card>
    }
  `,
  styles: `
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 20px;
    }
    .controls ui-field {
      flex: 0 1 240px;
    }
    @media (max-width: 760px) {
      .controls ui-field {
        flex: 1 1 100%;
      }
    }
  `,
})
export class PayoffPage {
  protected readonly sort = new Sort('key');
  protected readonly views = LOAN_VIEWS;
  protected readonly orders = ORDERS;
  protected readonly capital = capital;
  protected readonly ending = ending;
  protected readonly whole = (x: number) => money(x, { digits: 0 });

  private readonly router = inject(Router);
  private readonly state = urlState({ amount: '500', order: 'avalanche' });
  protected readonly typed = signal(this.state().amount);
  private readonly extra = computed(() => {
    const x = Number(this.state().amount);
    return Number.isFinite(x) ? Math.min(1e6, Math.max(0, x)) : 0;
  });
  protected readonly order = computed<Order>(() =>
    this.state().order === 'snowball' ? 'snowball' : 'avalanche',
  );
  protected readonly orderText = computed(() => ORDERS.find((o) => o.value === this.order())!.text);

  protected readonly data = get<Payoff>(() => ({ url: 'loans/payoff', query: { extra: this.extra() } }));
  protected readonly d = latest(this.data);
  constructor() {
    debounce(this.typed, { set: (amount) => this.set({ amount: amount || '0' }) });
    // One loan has nothing to plan against another; its own calculators answer the same question.
    effect(() => {
      const loans = this.d()?.loans;
      if (loans?.length === 1)
        void this.router.navigate(['/loans', loans[0]!.id], {
          queryParams: { view: 'calculators' },
          replaceUrl: true,
        });
    });
  }
  protected readonly plan = computed(() => this.d()![this.order()]);
  protected readonly total = computed(() => this.d()!.loans.reduce((s, l) => s + l.balance, 0));
  protected readonly chart = computed(() => lines(this.d()!.now, this.plan()));

  protected readonly title = computed(() => tr('loans.withoutLoansIn', { plan: ending(this.plan()) }));
  protected readonly lead = computed(() => {
    const g = gain(this.d()!.now, this.plan());
    if (g.months <= 0)
      return g.saved > 0
        ? tr('loans.lessInterestWhole', { saved: this.whole(g.saved) })
        : tr('loans.asScheduled');
    return tr('loans.earlierAndSaved', { months: span(g.months), saved: this.whole(g.saved) });
  });
  protected readonly rows = computed(() => {
    const { loans, now } = this.d()!;
    const end = (p: { loans: { id: number; end: string }[] }, id: number) =>
      p.loans.find((l) => l.id === id)!.end;
    const plan = this.plan();
    return loans.map((l) => ({
      ...l,
      key: end(plan, l.id),
      end: longMonth(end(plan, l.id)),
      nowKey: end(now, l.id),
      now: longMonth(end(now, l.id)),
    }));
  });
  protected readonly comparison = computed(() => {
    const d = this.d()!;
    const same =
      d.avalanche.end === d.snowball.end &&
      Math.abs(gain(d.now, d.avalanche).saved - gain(d.now, d.snowball).saved) < 1;
    return [
      { name: tr('loans.onlyInstallments'), plan: d.now },
      ...(same
        ? [{ name: tr('loans.anyOrder'), plan: d.avalanche }]
        : ORDERS.map((o) => ({ name: o.label, plan: d[o.value] }))),
    ].map(({ name, plan }) => ({
      name,
      end: ending(plan),
      cost: plan.interest + plan.fees,
      saved: gain(d.now, plan).saved,
    }));
  });

  protected readonly sum = sumOf;
  protected readonly payment = (l: { payment: number }) => l.payment;
  protected readonly balance = (l: { balance: number }) => l.balance;

  protected set(change: Partial<{ amount: string; order: string }>) {
    this.state.update((s) => ({ ...s, ...change }));
  }
}
