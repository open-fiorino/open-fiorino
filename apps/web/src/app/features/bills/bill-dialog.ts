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
import { Actions, Button, DayPipe, Dialog, Form, MoneyPipe, Stat } from '../../ui';
import { type BillView, cycleLabel } from './model';

/** One regular payment: what it is, how it is recognized, and removal. */
@Component({
  selector: 'app-bill-dialog',
  imports: [Actions, Button, DayPipe, Dialog, Form, MoneyPipe, Stat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bill(); as b) {
      <ui-dialog [heading]="b.name" [(open)]="open">
        <p class="meta">
          {{ b.kind === 'income' ? 'Wpływ' : 'Płatność' }} {{ cycle(b).toLowerCase() }} ·
          {{ b.account ?? 'bez konta' }} · {{ b.category ?? 'bez kategorii' }}
        </p>
        <div class="stats">
          <ui-stat label="Następna" [note]="b.estimated ? 'kwota szacowana' : ''">{{ b.next | day }}</ui-stat>
          <ui-stat label="Kwota">{{ b.amount | money }}</ui-stat>
          <ui-stat label="Średnio miesięcznie">{{ b.monthly | money }}</ui-stat>
          <ui-stat label="Razem w roku">{{ b.yearly | money }}</ui-stat>
        </div>
        <p>
          Rozpoznajemy po słowach „{{ b.pattern }}” w opisie transakcji{{
            b.account ? ' na koncie ' + b.account : ''
          }}.
          @if (b.lastCharge) {
            Ostatnie obciążenie: {{ b.lastCharge | day }}.
          } @else {
            Na wyciągach nie ma jeszcze obciążenia.
          }
        </p>
        @if (canChange()) {
          <form [uiForm]="form" (submitted)="remove(b)">
            <ui-actions>
              @if (confirming()) {
                <button uiButton="danger" [busy]="form.busy()">Usuń na pewno</button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń z listy</button>
              }
            </ui-actions>
          </form>
        }
      </ui-dialog>
    }
  `,
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
  `,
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
    this.saved.emit(`${b.name} usunięte z listy.`);
  }
}
