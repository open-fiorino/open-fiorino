import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import { type Operation, OPERATION_ICONS, OPERATION_NAMES, SOURCE_NAMES } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** Operations on the accounts; a click anywhere in a row opens its close look in the side panel. */
@Component({
  selector: 'app-operations-table',
  imports: [TranslocoPipe, DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact clickable">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ 'investments.operation' | transloco }}</th>
            <th scope="col">{{ 'common.date' | transloco }}</th>
            @if (!brief()) {
              <th scope="col" class="right">{{ 'investments.quantityShort' | transloco }}</th>
              <th scope="col" class="right">{{ 'investments.price' | transloco }}</th>
              <th scope="col" class="extra">{{ 'investments.account' | transloco }}</th>
            }
            <th scope="col" class="right">{{ 'common.amount' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.result' | transloco }}</th>
            <th scope="col" class="right">{{ 'investments.resultPercent' | transloco }}</th>
          </tr>
        </thead>
        <tbody>
          @for (o of rows(); track o.id) {
            <tr>
              <th scope="row" class="lead">
                <span class="what">
                  <span class="mark" [class.sell]="o.type === 'sell'"
                    ><ui-icon [name]="icons[o.type]" [size]="16"
                  /></span>
                  <span>
                    <button type="button" class="open" (click)="store.openOperation(o.id)">
                      {{ names[o.type] ?? o.type }}{{ o.name ? ': ' + o.name : '' }}
                    </button>
                    @if (o.source !== 'file') {
                      <ui-pill>{{ sources[o.source] }}</ui-pill>
                    }
                    <span class="sub hide-phone">{{ o.symbol ?? o.comment }}</span>
                    <span class="sub phone-only"
                      >{{ o.time | day
                      }}{{
                        o.quantity === null
                          ? ''
                          : ('investments.sharesPart' | transloco: { quantity: (o.quantity | qty) })
                      }}</span
                    >
                  </span>
                </span>
              </th>
              <td [attr.data-label]="'common.date' | transloco" class="nowrap">{{ o.time | day }}</td>
              @if (!brief()) {
                <td class="right" [attr.data-label]="'investments.quantityShort' | transloco">
                  {{ o.quantity | qty }}
                </td>
                <td class="right" [attr.data-label]="'investments.price' | transloco">
                  {{ o.shown.price === null ? '–' : (o.shown.price | money: '' : o.shown.priceCurrency) }}
                </td>
                <td class="extra">{{ o.account }}</td>
              }
              <td class="right key nowrap">
                <strong>{{ o.shown.amount | money: 'sign' : o.shown.currency }}</strong>
                @if (o.outcome; as made) {
                  <span class="sub phone-only" [class.up]="made.result > 0" [class.down]="made.result < 0">{{
                    'investments.resultInline' | transloco: { pct: (made.pct | pct: 'sign') }
                  }}</span>
                }
              </td>
              @let r = o.outcome;
              <td class="right nowrap" [class.up]="r && r.result > 0" [class.down]="r && r.result < 0">
                {{ r ? (r.result | money: 'sign' : r.currency) : '' }}
              </td>
              <td class="right nowrap" [class.up]="r && r.result > 0" [class.down]="r && r.result < 0">
                {{ r ? (r.pct | pct: 'sign') : '' }}
              </td>
            </tr>
          }
        </tbody>
      </table>
    </ui-table>
  `,
  styles: `
    .what {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .mark {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: var(--round);
      background: var(--accent-soft);
      color: var(--accent);
    }
    ui-pill {
      margin-left: 6px;
    }
    .mark.sell {
      background: var(--sunk);
      color: var(--text);
    }
  `,
})
export class OperationsTable {
  protected readonly store = inject(InvestmentsStore);
  readonly rows = input.required<Operation[]>();
  /** Without the columns a short list can do without. */
  readonly brief = input(false);
  protected readonly names: Record<string, string> = OPERATION_NAMES;
  protected readonly icons = OPERATION_ICONS;
  protected readonly sources = SOURCE_NAMES;
}
