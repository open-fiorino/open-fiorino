import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { Button, Card, Details, Icon, MoneyPipe, Skeleton, Table } from '../../ui';
import { type Deposit, type DepositList, ownerText, rateText, split, statusText } from './deposit-model';

/** Term deposits as a group of their own under the accounts, with their sum today. */
@Component({
  selector: 'app-deposits-card',
  imports: [Button, Card, Details, Failure, Icon, MoneyPipe, RouterLink, Skeleton, Table, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'deposits.heading' | transloco" data-testid="deposits">
      @if (data(); as d) {
        @if (groups().open.length) {
          <ui-table class="compact clickable">
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ 'deposits.bank' | transloco }}</th>
                  <th scope="col" class="right extra">{{ 'deposits.rate' | transloco }}</th>
                  <th scope="col" class="right extra">{{ 'deposits.earned' | transloco }}</th>
                  <th scope="col" class="right">{{ 'deposits.valueToday' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (x of groups().open; track x.id) {
                  <tr [attr.data-deposit]="x.id">
                    <th scope="row" class="lead">
                      @if (x.full) {
                        <a class="open" [routerLink]="['/accounts/deposits', x.id]">{{ x.bank }}</a>
                      } @else {
                        {{ x.bank }}
                      }
                      @if (line(x); as l) {
                        <span class="sub" [class.warn]="x.status === 'waiting'">{{ l }}</span>
                      }
                    </th>
                    <td class="right nowrap extra">{{ x.full ? rate(x.full.rate) : '–' }}</td>
                    <td class="right nowrap extra up">
                      {{ x.full?.earned ? (x.full!.earned | money: 'sign' : x.currency) : '–' }}
                    </td>
                    <td class="right nowrap key">
                      {{ x.value === null ? '–' : (x.value | money: '' : x.currency) }}
                      @if (x.currency !== 'PLN' && x.pln !== null) {
                        <span class="sub">{{ x.pln | money }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" class="lead">{{ 'common.total' | transloco }}</th>
                  <td class="extra"></td>
                  <td class="extra"></td>
                  <td class="right nowrap key" data-testid="deposits-sum">{{ d.total | money }}</td>
                </tr>
              </tfoot>
            </table>
          </ui-table>
          @if (d.unrated) {
            <p class="meta">{{ 'deposits.unrated' | transloco }}</p>
          }
        } @else {
          <p class="meta">{{ 'deposits.none' | transloco }}</p>
        }
        @if (canWrite()) {
          <p>
            <a uiButton="secondary" routerLink="/accounts/deposits/new">
              <ui-icon name="plus" />{{ 'deposits.add' | transloco }}
            </a>
          </p>
        }
        @if (groups().closed.length) {
          <ui-details [label]="'deposits.closedCount' | transloco: { n: groups().closed.length }">
            <ul class="closed">
              @for (x of groups().closed; track x.id) {
                <li>
                  @if (x.full) {
                    <a [routerLink]="['/accounts/deposits', x.id]">{{ x.bank }}</a>
                  } @else {
                    {{ x.bank }}
                  }
                  <span class="meta">{{ line(x) }}</span>
                </li>
              }
            </ul>
          </ui-details>
        }
      } @else if (list.error()) {
        <app-failure small [of]="list" />
      } @else {
        <ui-skeleton [block]="80" />
      }
    </ui-card>
  `,
  styles: `
    .warn {
      color: var(--warn);
    }
    .closed {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 8px;
    }
    .closed li {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
    }
  `,
})
export class DepositsCard {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly list = get<DepositList>(() => ({ url: 'deposits' }));
  protected readonly data = latest(this.list);
  protected readonly groups = computed(() => split(this.data()?.deposits ?? []));
  protected readonly rate = rateText;

  /** The owner and what it is doing now, in one line under the bank. */
  protected line(d: Deposit): string {
    return [statusText(d), ownerText(d)].filter(Boolean).join(' · ');
  }
}
