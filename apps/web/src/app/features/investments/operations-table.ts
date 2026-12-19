import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table } from '../../ui';
import { type Operation, OPERATION_ICONS, OPERATION_NAMES, SOURCE_NAMES } from './model';
import { InvestmentsStore } from './store';

/** Operations on the accounts; a click anywhere in a row opens its close look in the side panel. */
@Component({
  selector: 'app-operations-table',
  imports: [DayPipe, Icon, MoneyPipe, PercentPipe, Pill, QuantityPipe, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-table class="compact clickable">
      <table>
        <thead>
          <tr>
            <th scope="col">Operacja</th>
            <th scope="col">Data</th>
            @if (!brief()) {
              <th scope="col" class="right">Sztuki</th>
              <th scope="col" class="right">Cena</th>
              <th scope="col">Rachunek</th>
            }
            <th scope="col" class="right">Kwota</th>
            <th scope="col" class="right">Wynik</th>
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
                      }}{{ o.quantity === null ? '' : ', ' + (o.quantity | qty) + ' szt.' }}</span
                    >
                  </span>
                </span>
              </th>
              <td data-label="Data" class="nowrap">{{ o.time | day }}</td>
              @if (!brief()) {
                <td class="right" data-label="Sztuki">{{ o.quantity | qty }}</td>
                <td class="right" data-label="Cena">{{ o.price | qty }}</td>
                <td data-label="Rachunek">{{ o.account }}</td>
              }
              <td class="right key nowrap">
                <strong>{{ o.amount | money: 'sign' : o.currency }}</strong>
                @if (o.outcome; as r) {
                  <span class="sub phone-only" [class.up]="r.result > 0" [class.down]="r.result < 0"
                    >wynik {{ r.pct | pct: 'sign' }}</span
                  >
                }
              </td>
              <td class="right nowrap" data-label="Wynik">
                @if (o.outcome; as r) {
                  <span [class.up]="r.result > 0" [class.down]="r.result < 0"
                    >{{ r.result | money: 'sign' }}<span class="sub">{{ r.pct | pct: 'sign' }}</span></span
                  >
                }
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
