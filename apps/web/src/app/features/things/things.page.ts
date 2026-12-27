import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';
import { Button, Card, DayPipe, Details, Empty, MoneyPipe, Skeleton, Stat, Stats, Table } from '../../ui';
import { estimateText, heldTotal, KIND_NAMES, ownerText, type Thing, type ThingList } from './model';

/** Homes, cars and other things of value the person sees, with what each is worth today. */
@Component({
  selector: 'app-things-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    Failure,
    Header,
    HeaderAction,
    MoneyPipe,
    RouterLink,
    Skeleton,
    Stat,
    Stats,
    Table,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'things.title' | transloco">
        @if (canWrite()) {
          <a appMain icon="plus" [label]="'things.add' | transloco" routerLink="/things/new"></a>
        }
      </app-header>

      @if (list.value(); as l) {
        <ui-card>
          @if (l.things.length) {
            <ui-stats>
              <ui-stat [label]="'things.worthToday' | transloco">{{ total() | money }}</ui-stat>
            </ui-stats>
            <ui-table class="clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{{ 'common.name' | transloco }}</th>
                    <th scope="col" class="extra">{{ 'common.loan' | transloco }}</th>
                    <th scope="col" class="right">{{ 'things.valueToday' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of l.things; track t.id) {
                    <tr>
                      <th scope="row" class="lead">
                        @if (t.canChange && t.full) {
                          <a class="open name" [routerLink]="['/things', t.id, 'edit']">{{ t.name }}</a>
                        } @else {
                          <span class="name">{{ t.name }}</span>
                        }
                        <span class="sub">{{ about(t) }}</span>
                      </th>
                      <td class="extra" [attr.data-label]="'common.loan' | transloco">
                        @if (t.full?.loanId; as loanId) {
                          <a [routerLink]="['/loans', loanId]">{{ t.full?.loanName }}</a>
                        }
                      </td>
                      <td class="right num nowrap" [attr.data-label]="'things.valueToday' | transloco">
                        @if (t.value !== null) {
                          {{ t.value | money }}
                        } @else if (t.soldOn) {
                          <span class="meta">{{
                            'things.soldOn' | transloco: { date: (t.soldOn | day) }
                          }}</span>
                        } @else if (t.full) {
                          <span class="meta">{{
                            'things.boughtLater' | transloco: { date: (t.full.boughtOn | day) }
                          }}</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          } @else {
            <ui-empty
              scene="loans"
              [heading]="'things.emptyHeading' | transloco"
              [text]="canWrite() ? ('things.emptyText' | transloco) : ('things.emptyViewer' | transloco)"
            >
              @if (canWrite()) {
                <a uiButton routerLink="/things/new">{{ 'things.add' | transloco }}</a>
              }
            </ui-empty>
          }
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>{{ 'things.countHome' | transloco }}</p>
            @if (!l.index) {
              <p>{{ 'things.countNoIndex' | transloco }}</p>
            }
            <p>{{ 'things.countOther' | transloco }}</p>
            <p>{{ 'things.countTyped' | transloco }}</p>
            <p>{{ 'things.countWealth' | transloco }}</p>
            <p>{{ 'things.countLeftOut' | transloco }}</p>
          </ui-details>
        </ui-card>
      } @else if (list.error()) {
        <app-failure [of]="list" />
      } @else {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>
  `,
  styles: `
    .name {
      display: block;
    }
  `,
})
export class ThingsPage {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly list = get<ThingList>(() => ({ url: 'things' }));
  protected readonly total = computed(() => heldTotal(this.list.value()?.things ?? []));
  protected about(t: Thing): string {
    return [KIND_NAMES[t.kind], ownerText(t), t.estimate ? estimateText(t.estimate) : '']
      .filter(Boolean)
      .join(' · ');
  }
}
