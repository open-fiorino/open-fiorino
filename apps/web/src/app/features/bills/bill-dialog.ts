import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, DayPipe, Dialog, Form, MoneyPipe, Stat, Stats } from '../../ui';
import { type BillView, cycleLabel } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One regular payment: what it is, how it is recognized, and removal. */
@Component({
  selector: 'app-bill-dialog',
  imports: [TranslocoPipe, Stats, Actions, Button, DayPipe, Dialog, Form, MoneyPipe, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bill(); as b) {
      <ui-dialog [heading]="b.name" [(open)]="open">
        <p class="meta">
          {{ b.kind === 'income' ? ('bills.income' | transloco) : ('bills.payment' | transloco) }}
          {{ cycle(b).toLowerCase() }} · {{ b.account ?? ('bills.noAccount' | transloco) }} ·
          {{ b.category ?? ('bills.noCategory' | transloco) }}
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
          <form [uiForm]="form" (submitted)="remove(b)">
            <ui-actions>
              @if (confirming()) {
                <button uiButton="danger" [busy]="form.busy()">
                  {{ 'common.confirmRemove' | transloco }}
                </button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">
                  {{ 'bills.removeFromList' | transloco }}
                </button>
              }
            </ui-actions>
          </form>
        }
      </ui-dialog>
    }
  `,
  styles: ``,
})
export class BillDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly bill = input<BillView | null>(null);
  readonly canChange = input(false);
  readonly saved = output<string>();

  protected readonly confirming = signal(false);
  protected readonly cycle = (b: BillView) => cycleLabel(b.cycle);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.confirming.set(false);
        this.form.reset();
      });
    });
  }

  protected async remove(b: BillView) {
    if (!(await this.form.run(() => this.api.delete(`bills/${b.id}`)))) return;
    this.open.set(false);
    this.saved.emit(tr('bills.removed', { name: b.name }));
  }
}
