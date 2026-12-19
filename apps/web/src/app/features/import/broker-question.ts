import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { tr } from '../../core/i18n';
import { Actions, Button, Card, Choices, Notice, type Option } from '../../ui';
import type { Mapping, Question } from './broker-model';
import { type ColumnField, ColumnMap } from './column-map';
import { TranslocoPipe } from '@jsverse/transloco';

const START: Mapping = { headerRows: 1, date: 0, type: 1, amount: 2 };

/** A file nobody recognised, or two did: the person picks the kind or points at the columns. */
@Component({
  selector: 'app-broker-question',
  imports: [TranslocoPipe, Actions, Button, Card, Choices, ColumnMap, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="file()">
      <ui-notice kind="info">
        {{ question().message }}
        @if (question().needs === 'mapping') {
          {{ 'import.mappingHint' | transloco }}
        }
      </ui-notice>
      @if (question().needs === 'adapter') {
        <ui-choices [label]="'import.fileFormat' | transloco" [options]="candidates()" [(value)]="adapter" />
      } @else {
        <app-column-map [grid]="question().grid" [fields]="fields" [(mapping)]="mapping" />
      }
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      <ui-actions>
        <button uiButton type="button" [busy]="busy()" (click)="send()">
          {{ 'import.showPreview' | transloco }}
        </button>
        <button uiButton="link" type="button" (click)="cancelled.emit()">
          {{ 'import.skipFile' | transloco }}
        </button>
      </ui-actions>
    </ui-card>
  `,
})
export class BrokerQuestion {
  readonly file = input.required<string>();
  readonly question = input.required<Question>();
  readonly busy = input(false);
  readonly error = input('');
  readonly answered = output<{ adapter?: string; mapping?: Mapping }>();
  readonly cancelled = output();

  protected readonly candidates = computed<Option<string>[]>(() =>
    this.question().candidates.map((c) => ({ value: c.id, label: c.name })),
  );
  protected readonly adapter = linkedSignal(() => this.question().candidates[0]?.id ?? '');
  protected readonly mapping = signal<Mapping>(START);
  protected readonly fields: ColumnField<keyof Mapping>[] = [
    { key: 'date', label: tr('import.dateColumn') },
    { key: 'type', label: tr('import.operationKind'), hint: tr('import.operationKindHint') },
    { key: 'amount', label: tr('import.amountColumn') },
    { key: 'symbol', label: tr('import.symbol'), optional: true },
    { key: 'quantity', label: tr('import.quantity'), optional: true },
    { key: 'price', label: tr('import.price'), optional: true },
    { key: 'comment', label: tr('import.comment'), optional: true },
  ];

  protected send() {
    this.answered.emit(
      this.question().needs === 'adapter' ? { adapter: this.adapter() } : { mapping: this.mapping() },
    );
  }
}
