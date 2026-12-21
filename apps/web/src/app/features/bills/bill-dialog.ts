import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { Actions, Button, DayPipe, Dialog, Icon, MoneyPipe, Stat, Stats } from '../../ui';
import { type BillView, cycleLabel } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** One regular payment: what it is, how it is recognized. */
@Component({
  selector: 'app-bill-dialog',
  imports: [TranslocoPipe, Stats, Actions, Button, DayPipe, Dialog, Icon, MoneyPipe, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bill(); as b) {
      <ui-dialog [heading]="b.name" [(open)]="open">
        <p class="meta">
          {{ b.kind === 'income' ? ('bills.income' | transloco) : ('bills.payment' | transloco) }}
          {{ cycle(b).toLowerCase() }} · {{ b.account ?? ('bills.noAccount' | transloco) }}
        </p>
        <ui-stats>
          <ui-stat
            [label]="'bills.next' | transloco"
            [note]="b.estimated ? ('bills.estimatedAmount' | transloco) : ''"
            >{{ b.next | day }}</ui-stat
          >
          <ui-stat [label]="'common.amount' | transloco">{{ b.amount | money }}</ui-stat>
          <ui-stat [label]="'bills.averageMonthly' | transloco">{{ b.monthly | money }}</ui-stat>
          <ui-stat [label]="'bills.totalYearly' | transloco">{{ b.yearly | money }}</ui-stat>
        </ui-stats>
        <p>
          {{
            'bills.recognizedBy'
              | transloco
                : {
                    pattern: b.pattern,
                    more: b.account ? ('bills.onAccount' | transloco: { account: b.account }) : '',
                  }
          }}
          @if (b.lastCharge) {
            {{ 'bills.lastCharge' | transloco: { lastCharge: (b.lastCharge | day) } }}
          } @else {
            {{ 'bills.noChargeYet' | transloco }}
          }
        </p>
        @if (canChange()) {
          <ui-actions>
            <button uiButton="secondary" type="button" (click)="edit.emit(b)">
              <ui-icon name="edit" />{{ 'common.change' | transloco }}
            </button>
          </ui-actions>
        }
      </ui-dialog>
    }
  `,
})
export class BillDialog {
  readonly open = model(false);
  readonly bill = input<BillView | null>(null);
  readonly canChange = input(false);
  readonly edit = output<BillView>();
  protected readonly cycle = (b: BillView) => cycleLabel(b.cycle);
}
