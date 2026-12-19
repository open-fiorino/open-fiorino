import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  Choices,
  DayPipe,
  Details,
  Field,
  FileDrop,
  Form,
  Icon,
  Notice,
  type Option,
  Pill,
  plural,
  UiInput,
} from '../../ui';
import { type Portfolio, WRAPPERS } from '../investments/model';
import { type ColumnField, ColumnMap } from './column-map';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Adapter {
  id: string;
  broker: string;
  name: string;
  verified: boolean;
  hint: string;
  accept: string;
}
interface Result {
  needs?: undefined;
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string;
  dateTo: string;
  warnings: string[];
}
interface Question {
  needs: 'adapter' | 'mapping';
  message: string;
  candidates: { id: string; name: string }[];
  grid: string[][];
}
interface Mapping {
  headerRows: number;
  date: number;
  type: number;
  amount: number;
  symbol?: number;
  quantity?: number;
  price?: number;
  comment?: number;
}
interface Outcome {
  file: string;
  result?: Result;
  error?: string;
}

const START: Mapping = { headerRows: 1, date: 0, type: 1, amount: 2 };

/**
 * Account history from any broker: drop files, the format is recognised; when it is not sure, the person
 * picks the format or points at the columns, and the same file goes again.
 */
@Component({
  selector: 'app-broker-import',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Card,
    Choices,
    ColumnMap,
    DayPipe,
    Details,
    Field,
    FileDrop,
    Form,
    FormsModule,
    Icon,
    Notice,
    Pill,
    RouterLink,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'import.brokerHistory' | transloco">
      @if (asked(); as a) {
        <form [uiForm]="answer" (submitted)="resend()">
          <ui-notice kind="info">
            <strong>{{ a.file.name }}</strong><br />
            {{ a.question.message }}
            @if (a.question.needs === 'mapping') {
              {{ 'import.mappingHint' | transloco }}
            }
          </ui-notice>
          @if (a.question.needs === 'adapter') {
            <ui-choices
              [label]="'import.fileFormat' | transloco"
              [options]="candidates()"
              [(value)]="adapter"
            />
          } @else {
            <app-column-map [grid]="a.question.grid" [fields]="fields" [(mapping)]="mapping">
              <ui-field [label]="'import.accountLabel' | transloco" [hint]="'import.accountHint' | transloco">
                <select uiInput name="accountId" [(ngModel)]="accountId">
                  <option [ngValue]="null">{{ 'import.newAccountFromFile' | transloco }}</option>
                  @for (acc of accounts(); track acc.id) {
                    <option [ngValue]="acc.id">{{ acc.name }}</option>
                  }
                </select>
              </ui-field>
            </app-column-map>
          }
          <ui-actions>
            <button uiButton [busy]="answer.busy()">{{ 'import.uploadFile' | transloco }}</button>
            <button uiButton="link" type="button" (click)="skip()">
              {{ 'import.skipFile' | transloco }}
            </button>
          </ui-actions>
        </form>
      } @else {
        <ui-file-drop
          [heading]="'import.dropFile' | transloco"
          [hint]="'import.brokerFormats' | transloco"
          [accept]="accept()"
          [multiple]="true"
          [busy]="busy()"
          (files)="send($event)"
        />
        <ui-field
          class="narrow"
          [label]="'import.accountKind' | transloco"
          [hint]="'import.accountKindHint' | transloco"
        >
          <select uiInput [(ngModel)]="wrapper">
            <option value="">{{ 'import.detectFromFile' | transloco }}</option>
            @for (w of wrappers; track w.value) {
              <option [value]="w.value">{{ w.label }}</option>
            }
          </select>
        </ui-field>
      }
      @for (o of outcomes(); track $index) {
        @if (o.result; as r) {
          <ui-notice kind="success">
            <strong>{{ o.file }}</strong><br />
            {{
              'import.brokerResult'
                | transloco
                  : {
                      summary: summary(r),
                      dateFrom: (r.dateFrom | day),
                      dateTo: (r.dateTo | day),
                      accountName: r.accountName,
                    }
            }}
          </ui-notice>
          @for (w of r.warnings; track w) {
            <ui-notice kind="warning">{{ w }}</ui-notice>
          }
        } @else {
          <ui-notice kind="error"
            ><strong>{{ o.file }}</strong
            ><br />{{ o.error }}</ui-notice
          >
        }
      }
      @if (done() && chartLink()) {
        <div>
          <a uiButton routerLink="/investments"
            ><ui-icon name="chart" />{{ 'import.seeChart' | transloco }}</a
          >
        </div>
      }
      @if (adapters.value(); as list) {
        <div class="formats">
          <p class="meta">{{ 'import.knownFiles' | transloco }}</p>
          <ul>
            @for (f of list; track f.id) {
              <li>
                <strong>{{ f.name }}</strong>&ngsp;
                @if (!f.verified) {
                  <ui-pill kind="warn">{{ 'import.inTesting' | transloco }}</ui-pill>
                }
                <span class="meta">{{ f.hint }}</span>
              </li>
            }
          </ul>
          <p class="meta">
            {{ 'import.manualIn' | transloco }}
            <a routerLink="/investments">{{ 'import.investmentsLink' | transloco }}</a>
            {{ 'import.manualOut' | transloco }}
          </p>
        </div>
      }
      <ui-details [label]="'import.whereFile' | transloco">
        <p>
          {{ 'import.whereFileText' | transloco }}
        </p>
        <p>
          {{ 'import.testingText' | transloco }}
        </p>
        <p>
          {{ 'import.noFilesText' | transloco }}
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
    .narrow {
      max-width: 380px;
    }
    .formats p {
      margin: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 8px 0;
      padding-left: 20px;
    }
    li .meta {
      display: block;
    }
  `,
})
export class BrokerImport {
  private readonly api = inject(Api);
  /** Shows "Zobacz wykres" after a successful upload. */
  readonly chartLink = input(true);
  /** After all files are sent; true when at least one of them was read. */
  readonly imported = output<boolean>();

  protected readonly wrappers = WRAPPERS;
  protected readonly wrapper = signal('');
  protected readonly adapters = get<Adapter[]>(() => ({ url: 'imports/adapters' }));
  protected readonly accept = computed(() => {
    const types = (this.adapters.value() ?? []).flatMap((a) => a.accept.split(','));
    return [...new Set([...types, '.csv', '.xlsx'].map((t) => t.trim()).filter(Boolean))].join(',');
  });
  protected readonly busy = signal(false);
  protected readonly outcomes = signal<Outcome[]>([]);
  protected readonly done = signal(false);

  protected readonly asked = signal<{ file: File; question: Question } | null>(null);
  protected readonly answer = new Submit();
  protected readonly candidates = computed<Option<string>[]>(() => {
    const names = new Map((this.adapters.value() ?? []).map((a) => [a.id, a.hint]));
    return (this.asked()?.question.candidates ?? []).map((c) => ({
      value: c.id,
      label: c.name,
      note: names.get(c.id),
    }));
  });
  protected readonly adapter = signal('');
  protected readonly fields: ColumnField<keyof Mapping>[] = [
    { key: 'date', label: tr('import.dateColumn') },
    { key: 'type', label: tr('import.operationKind'), hint: tr('import.operationKindHint') },
    { key: 'amount', label: tr('import.amountColumn') },
    { key: 'symbol', label: tr('import.symbol'), optional: true },
    { key: 'quantity', label: tr('import.quantity'), optional: true },
    { key: 'price', label: tr('import.price'), optional: true },
    { key: 'comment', label: tr('import.comment'), optional: true },
  ];
  protected readonly mapping = signal<Mapping>(START);
  protected readonly portfolio = get<Portfolio>(() =>
    this.asked()?.question.needs === 'mapping' ? { url: 'investments/portfolio' } : undefined,
  );
  protected readonly accounts = computed(() =>
    (this.portfolio.value()?.accounts ?? []).filter((a) => a.canChange),
  );
  protected readonly accountId = signal<number | null>(null);

  private queue: File[] = [];
  private ok = false;

  protected async send(files: File[]) {
    this.outcomes.set([]);
    this.done.set(false);
    this.queue = [...files];
    this.ok = false;
    await this.drain();
  }

  protected async resend() {
    const a = this.asked();
    if (!a) return;
    const fields: Record<string, string> = {};
    if (a.question.needs === 'adapter') fields['adapter'] = this.adapter();
    else {
      fields['mapping'] = JSON.stringify(this.mapping());
      if (this.accountId()) fields['accountId'] = String(this.accountId());
    }
    let answer: Result | Question | undefined;
    if (!(await this.answer.run(async () => (answer = await this.upload(a.file, fields))))) return;
    if (answer) this.take(a.file, answer);
    if (!this.asked()) await this.drain();
  }

  protected async skip() {
    this.asked.set(null);
    await this.drain();
  }

  protected summary(r: Result): string {
    const added = tr('import.addedOperations', { count: plural(r.rowsNew, 'import.operationCount') });
    return r.rowsDup ? tr('import.addedAndSkipped', { added, rowsDup: r.rowsDup }) : added;
  }

  private async drain() {
    this.busy.set(true);
    let file: File | undefined;
    while (!this.asked() && (file = this.queue.shift())) {
      try {
        this.take(file, await this.upload(file));
      } catch (e) {
        this.outcomes.update((o) => [...o, { file: file!.name, error: errorText(e) }]);
      }
    }
    this.busy.set(false);
    if (!this.asked()) this.imported.emit(this.ok);
  }

  private take(file: File, answer: Result | Question) {
    if (answer.needs) {
      this.answer.reset();
      this.adapter.set(answer.candidates[0]?.id ?? '');
      this.mapping.set(START);
      this.accountId.set(null);
      this.asked.set({ file, question: answer });
      return;
    }
    this.asked.set(null);
    this.ok = true;
    this.done.set(true);
    this.outcomes.update((o) => [...o, { file: file.name, result: answer }]);
  }

  private upload(file: File, fields: Record<string, string> = {}) {
    if (this.wrapper()) fields['wrapper'] = this.wrapper();
    return this.api.upload<Result | Question>('imports/broker', file, fields);
  }
}
