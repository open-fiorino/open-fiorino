import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Card, DayPipe, FileDrop, Notice, plural, Skeleton } from '../../ui';
import { BrokerReview } from './broker-review';
import type { FileSource, ImportPreview, ImportResult, Mapping, Question } from './broker-model';
import { FileSteps, SourceTiles } from './file-sources';
import { BrokerQuestion } from './broker-question';
import { TranslocoPipe } from '@jsverse/transloco';

/** One file on its way: what was sent with it and what came back. */
interface Current {
  file: File;
  adapter?: string;
  mapping?: Mapping;
  question?: Question;
  preview?: ImportPreview;
}
interface Outcome {
  file: string;
  result?: ImportResult;
  error?: string;
}

const OTHER = 'other';

/**
 * Account history from a broker, step by step: whose file it is, where to get it, whose account, and what will
 * be saved. A file dropped at once is recognised; when none knows it, the person points at the columns.
 */
@Component({
  selector: 'app-broker-import',
  imports: [
    TranslocoPipe,
    BrokerQuestion,
    BrokerReview,
    Card,
    DayPipe,
    FileDrop,
    FileSteps,
    SourceTiles,
    Notice,
    RouterLink,
    Skeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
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
          @if (chartLink()) {
            <a routerLink="/investments">{{ 'import.seeChart' | transloco }}</a>
          }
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

    @if (current(); as c) {
      @if (c.preview; as p) {
        <app-broker-review
          [file]="c.file.name"
          [preview]="p"
          [busy]="busy()"
          [error]="error()"
          (recount)="read($event)"
          (saved)="save($event)"
          (cancelled)="next()"
        />
      } @else if (c.question; as q) {
        <app-broker-question
          [file]="c.file.name"
          [question]="q"
          [busy]="busy()"
          [error]="error()"
          (answered)="answer($event)"
          (cancelled)="next()"
        />
      } @else {
        <ui-card [heading]="c.file.name" [lead]="'import.readingFile' | transloco" role="status">
          <ui-skeleton [block]="160" />
        </ui-card>
      }
    } @else if (source(); as s) {
      <app-file-steps
        [source]="s"
        [busy]="busy()"
        (files)="send($event.files, $event.kind)"
        (back)="picked.set(null)"
      />
    } @else {
      <ui-card [heading]="'import.whereFrom' | transloco" [lead]="'import.whereFromLead' | transloco">
        <app-source-tiles [sources]="[...sources(), other]" [plain]="other.id" (pick)="picked.set($event)" />
        <ui-file-drop
          [heading]="'import.dropAny' | transloco"
          [hint]="'import.dropAnyHint' | transloco"
          [accept]="accept()"
          [multiple]="true"
          [busy]="busy()"
          (files)="send($event)"
        />
      </ui-card>
    }
  `,
})
export class BrokerImport {
  private readonly api = inject(Api);
  /** Shows "Zobacz wykres" after a successful upload. */
  readonly chartLink = input(true);
  /** After all files are done; true when at least one of them was saved. */
  readonly imported = output<boolean>();

  private readonly list = get<FileSource[]>(() => ({ url: 'imports/adapters' }));
  protected readonly sources = computed(() => this.list.value() ?? []);
  /** Any file with a table: the person points at its columns. */
  protected readonly other: FileSource = {
    id: OTHER,
    broker: OTHER,
    name: tr('import.otherFile'),
    kinds: [
      {
        id: '',
        name: tr('import.otherKind'),
        brings: tr('import.otherBrings'),
        steps: [tr('import.otherStep1'), tr('import.otherStep2'), tr('import.otherStep3')],
        accept: '.csv,.xlsx',
        verified: true,
      },
    ],
  };
  protected readonly picked = signal<string | null>(null);
  protected readonly source = computed(() =>
    this.picked() === OTHER ? this.other : this.sources().find((s) => s.id === this.picked()),
  );
  protected readonly accept = computed(() => {
    const types = this.sources().flatMap((s) => s.kinds.flatMap((k) => k.accept.split(',')));
    return [...new Set([...types, '.csv', '.xlsx'])].join(',');
  });

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly current = signal<Current | null>(null);
  protected readonly outcomes = signal<Outcome[]>([]);
  private queue: { file: File; adapter?: string }[] = [];
  private ok = false;

  protected summary(r: ImportResult): string {
    const added = tr('import.addedOperations', { count: plural(r.rowsNew, 'import.operationCount') });
    return r.rowsDup ? tr('import.addedAndSkipped', { added, rowsDup: r.rowsDup }) : added;
  }

  protected async send(files: File[], adapter?: string) {
    this.outcomes.set([]);
    this.ok = false;
    this.queue = files.map((file) => ({ file, adapter: adapter || undefined }));
    await this.next();
  }

  /** The next file of the drop, or the end. */
  protected async next() {
    const item = this.queue.shift();
    this.error.set('');
    this.current.set(item ?? null);
    if (item) await this.read({});
    else if (this.ok) this.imported.emit(true);
  }

  /** Reads the file and counts what it would add; nothing is saved. */
  protected async read(fields: Record<string, string>) {
    const c = this.current();
    if (!c) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const answer = await this.api.upload<ImportPreview | Question>(
        'imports/broker',
        c.file,
        this.fields(c, { ...fields, preview: 'true' }),
      );
      this.current.set(
        answer.needs
          ? { ...c, preview: undefined, question: answer }
          : { ...c, question: undefined, preview: answer },
      );
    } catch (e) {
      this.fail(c, e);
    }
    this.busy.set(false);
    if (!this.current()) await this.next();
  }

  protected async answer(a: { adapter?: string; mapping?: Mapping }) {
    this.current.update((c) => c && { ...c, ...a });
    await this.read({});
  }

  protected async save(fields: Record<string, string>) {
    const c = this.current();
    if (!c) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.api.upload<ImportResult>('imports/broker', c.file, this.fields(c, fields));
      this.ok = true;
      this.outcomes.update((o) => [...o, { file: c.file.name, result }]);
      this.busy.set(false);
      await this.next();
    } catch (e) {
      this.error.set(errorText(e));
      this.busy.set(false);
    }
  }

  private fields(c: Current, more: Record<string, string>) {
    return {
      ...(c.adapter ? { adapter: c.adapter } : {}),
      ...(c.mapping ? { mapping: JSON.stringify(c.mapping) } : {}),
      ...more,
    };
  }

  /** A file that cannot be read steps aside; a mistake in an answer leaves it to be corrected. */
  private fail(c: Current, e: unknown) {
    if (c.question || c.preview) return this.error.set(errorText(e));
    this.outcomes.update((o) => [...o, { file: c.file.name, error: errorText(e) }]);
    this.current.set(null);
  }
}
