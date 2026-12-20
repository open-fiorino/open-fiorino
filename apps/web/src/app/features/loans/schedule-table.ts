import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { sumOf, SortHead, Sort, Button, DayPipe, Icon, MoneyPipe, QuantityPipe, Table } from '../../ui';
import { byYear, type Installment } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Schedule year by year; a year opens into its months. */
@Component({
  selector: 'app-schedule-table',
  imports: [TranslocoPipe, Button, DayPipe, Icon, MoneyPipe, QuantityPipe, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact">
      <table>
        <thead>
          <tr>
            <th scope="col" [uiSort]="sort" key="year">{{ 'common.year' | transloco }}</th>
            <th scope="col" class="right" [uiSort]="sort" key="payment">
              {{ 'loans.installments' | transloco }}
            </th>
            <th scope="col" class="right extra narrow" [uiSort]="sort" key="principal">
              {{ 'loans.principal' | transloco }}
            </th>
            <th scope="col" class="right" [uiSort]="sort" key="interest">
              {{ 'common.interest' | transloco }}
            </th>
            <th scope="col" class="right" [uiSort]="sort" key="overpayment">
              {{ 'loans.overpayments' | transloco }}
            </th>
            <th scope="col" class="right" [uiSort]="sort" key="balance">
              {{ 'loans.balanceAtEnd' | transloco }}
            </th>
          </tr>
        </thead>
        <tbody>
          @for (y of sort.rows(years()); track y.year) {
            <tr [class.past]="y.months[y.months.length - 1].date <= today()">
              <th scope="row" class="lead">
                <button
                  uiButton="link"
                  type="button"
                  [attr.aria-expanded]="open().has(y.year)"
                  (click)="toggle(y.year)"
                >
                  <ui-icon name="chevron" [class.turned]="!open().has(y.year)" />{{ y.year }}
                </button>
                <span class="sub narrow-only"
                  >{{ 'loans.principal' | transloco }}: {{ y.principal | money }}</span
                >
                <span class="sub phone-only">{{
                  'loans.yearLine'
                    | transloco: { payment: (y.payment | money), interest: (y.interest | money) }
                }}</span>
              </th>
              <td class="right" [attr.data-label]="'loans.installments' | transloco">
                {{ y.payment | money }}
              </td>
              <td class="right extra narrow" [attr.data-label]="'loans.principal' | transloco">
                {{ y.principal | money }}
              </td>
              <td class="right" [attr.data-label]="'common.interest' | transloco">
                {{ y.interest | money }}
              </td>
              <td class="right" [attr.data-label]="'loans.overpayments' | transloco">
                {{ y.overpayment ? (y.overpayment | money) : '–' }}
              </td>
              <td class="right key">{{ y.balance | money }}</td>
            </tr>
            @if (open().has(y.year)) {
              @for (m of y.months; track m.n) {
                <tr class="month" [class.past]="m.date <= today()">
                  <th scope="row" class="lead">
                    {{ m.date | day
                    }}<span class="sub">{{
                      'loans.installmentLine' | transloco: { n: m.n, rate: (m.rate | qty) }
                    }}</span>
                    <span class="sub narrow-only"
                      >{{ 'loans.principal' | transloco }}: {{ m.principal | money }}</span
                    >
                    <span class="sub phone-only">{{
                      'loans.installmentDetail'
                        | transloco
                          : {
                              payment: (m.payment | money),
                              principal: (m.principal | money),
                              interest: (m.interest | money),
                            }
                    }}</span>
                  </th>
                  <td class="right" [attr.data-label]="'loans.installment' | transloco">
                    {{ m.payment | money }}
                  </td>
                  <td class="right extra narrow" [attr.data-label]="'loans.principal' | transloco">
                    {{ m.principal | money }}
                  </td>
                  <td class="right" [attr.data-label]="'common.interest' | transloco">
                    {{ m.interest | money }}
                  </td>
                  <td class="right" [attr.data-label]="'loans.overpayment' | transloco">
                    {{ m.overpayment ? (m.overpayment | money) : '–' }}
                  </td>
                  <td class="right key">{{ m.balance | money }}</td>
                </tr>
              }
            }
          }
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="lead">
              {{ 'common.total' | transloco }}
              <span class="sub narrow-only"
                >{{ 'loans.principal' | transloco }}: {{ sums().principal | money: '' }}</span
              >
              <span class="sub phone-only">{{
                'loans.yearLine'
                  | transloco
                    : { payment: (sums().payment | money: ''), interest: (sums().interest | money: '') }
              }}</span>
            </th>
            <td class="right" [attr.data-label]="'loans.installments' | transloco">
              {{ sums().payment | money: '' }}
            </td>
            <td class="right extra narrow" [attr.data-label]="'loans.principal' | transloco">
              {{ sums().principal | money: '' }}
            </td>
            <td class="right" [attr.data-label]="'common.interest' | transloco">
              {{ sums().interest | money: '' }}
            </td>
            <td class="right" [attr.data-label]="'loans.overpayments' | transloco">
              {{ sums().overpayment | money: '' }}
            </td>
            <td class="key"></td>
          </tr>
        </tfoot>
      </table>
    </ui-table>
  `,
  styles: `
    .turned {
      transform: rotate(-90deg);
    }
    tr.month > * {
      background: var(--bg);
      font-size: var(--type-m);
    }
    tr.month th {
      font-weight: 400;
      padding-left: 34px;
    }
    tr.past .key {
      color: var(--text-2);
    }
    @media (max-width: 760px) {
      tr.month th {
        padding-left: 12px;
      }
      tr.month > * {
        background: none;
      }
      tr.month {
        padding-left: 12px;
        background: var(--bg);
      }
    }
  `,
})
export class ScheduleTable {
  protected readonly sort = new Sort('year');
  readonly rows = input.required<Installment[]>();
  readonly today = input.required<string>();
  protected readonly years = computed(() => byYear(this.rows()));
  protected readonly sums = computed(() => ({
    payment: sumOf(this.years(), (y) => y.payment),
    principal: sumOf(this.years(), (y) => y.principal),
    interest: sumOf(this.years(), (y) => y.interest),
    overpayment: sumOf(this.years(), (y) => y.overpayment),
  }));
  protected readonly open = signal(new Set<string>());

  protected toggle(year: string) {
    const next = new Set(this.open());
    if (!next.delete(year)) next.add(year);
    this.open.set(next);
  }
}
