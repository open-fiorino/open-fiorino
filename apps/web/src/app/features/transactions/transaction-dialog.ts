import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Check, DayPipe, Dialog, Field, MoneyPipe, Notice, plural, UiInput } from '../../ui';
import type { Category, Transaction } from './model';

/** Category of one transaction, a rule for similar ones and the own-transfer mark. */
@Component({
  selector: 'app-transaction-dialog',
  imports: [Button, Check, DayPipe, Dialog, Field, FormsModule, MoneyPipe, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Transakcja" [(open)]="open">
      @if (tx(); as t) {
        <form class="stack" (ngSubmit)="save(t)">
          <div class="head">
            <div>
              <strong>{{ t.description || t.counterparty }}</strong>
              <span class="meta"
                >{{ t.counterparty && t.description ? t.counterparty + ' · ' : '' }}{{ t.date | day }} ·
                {{ t.account }}</span
              >
            </div>
            <strong class="num">{{ t.amount | money: 'sign' : t.currency }}</strong>
          </div>
          <ui-field label="Kategoria">
            <select uiInput name="category" [(ngModel)]="categoryId">
              <option [ngValue]="null">Bez kategorii</option>
              @for (c of categories(); track c.id) {
                <option [ngValue]="c.id">{{ c.name }}</option>
              }
            </select>
          </ui-field>
          <ui-check
            label="Zawsze tak dla podobnych"
            hint="Także wcześniejsze transakcje z tym słowem w opisie trafią do tej kategorii."
            [(checked)]="always"
          />
          @if (always()) {
            <ui-field label="Słowo z opisu" hint="Po nim rozpoznamy podobne transakcje.">
              <input uiInput name="rule" [(ngModel)]="rule" />
            </ui-field>
          }
          <ui-check
            label="Przelew między moimi kontami"
            hint="Nie liczy się do wydatków ani wpływów."
            [(checked)]="transfer"
          />
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          <div class="row between">
            @if (t.source === 'manual') {
              @if (confirming()) {
                <button uiButton="danger" type="button" (click)="remove(t)">Usuń na pewno</button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń transakcję</button>
              }
            } @else {
              <span></span>
            }
            <button uiButton type="submit" [busy]="busy()">Zapisz</button>
          </div>
        </form>
      }
    </ui-dialog>
  `,
  styles: `
    .head {
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
    .head span {
      display: block;
    }
  `,
})
export class TransactionDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly tx = input<Transaction | null>(null);
  readonly categories = input<Category[]>([]);
  readonly saved = output<string>();

  protected readonly categoryId = signal<number | null>(null);
  protected readonly always = signal(false);
  protected readonly rule = signal('');
  protected readonly transfer = signal(false);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly confirming = signal(false);

  constructor() {
    effect(() => {
      const t = this.tx();
      if (!this.open() || !t) return;
      this.categoryId.set(t.categoryId);
      this.always.set(false);
      this.rule.set(t.pattern);
      this.transfer.set(t.transfer);
      this.error.set('');
      this.confirming.set(false);
    });
  }

  protected async save(t: Transaction) {
    this.busy.set(true);
    this.error.set('');
    try {
      const body: Record<string, unknown> = {};
      if (this.categoryId() !== t.categoryId || this.always()) body['categoryId'] = this.categoryId();
      if (this.always()) body['rule'] = this.rule();
      if (this.transfer() !== t.transfer) body['transfer'] = this.transfer();
      const r = await this.api.patch<{ changed: number }>(`bank/transactions/${t.id}`, body);
      this.open.set(false);
      this.saved.emit(
        r.changed
          ? `Zapisane. Reguła zmieniła też ${plural(r.changed, 'transakcję', 'transakcje', 'transakcji')}.`
          : 'Zapisane.',
      );
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }

  protected async remove(t: Transaction) {
    try {
      await this.api.delete(`bank/transactions/${t.id}`);
      this.open.set(false);
      this.saved.emit('Transakcja usunięta.');
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
