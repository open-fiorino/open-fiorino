import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { Api, errorText } from '../../core/api';
import { Card, Skeleton } from '../../ui';
import { BrokerReview } from './broker-review';
import type { ImportPreview, ImportResult, Mapping, Question } from './broker-model';
import { BrokerQuestion } from './broker-question';
import type { FileOutcome } from './import-done';
import { TranslocoPipe } from '@jsverse/transloco';

/** One file on its way: what was sent with it and what came back. */
interface Current {
  file: File;
  adapter?: string;
  mapping?: Mapping;
  question?: Question;
  preview?: ImportPreview;
}
/** Account history from a broker: whose account it is, of what kind, and what will be saved. */
@Component({
  selector: 'app-broker-import',
  imports: [TranslocoPipe, BrokerQuestion, BrokerReview, Card, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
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
    }
  `,
})
export class BrokerImport {
  private readonly api = inject(Api);
  /** After all files are done: what came of each. */
  readonly finished = output<FileOutcome[]>();

  /** A file is being read or waits for an answer. */
  readonly active = computed(() => !!this.current());
  readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly current = signal<Current | null>(null);
  private outcomes: FileOutcome[] = [];
  private queue: { file: File; adapter?: string }[] = [];

  /** Takes files, of a known kind or to be recognised. */
  async send(files: File[], adapter?: string) {
    this.outcomes = [];
    this.queue = files.map((file) => ({ file, adapter: adapter || undefined }));
    await this.next();
  }

  /** The next file of the drop, or the end. */
  protected async next() {
    const item = this.queue.shift();
    this.error.set('');
    this.current.set(item ?? null);
    if (item) await this.read({});
    else if (this.outcomes.length) this.finished.emit(this.outcomes);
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
      this.outcomes.push({ file: c.file.name, saved: { kind: 'broker', ...result } });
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
    this.outcomes.push({ file: c.file.name, error: errorText(e) });
    this.current.set(null);
  }
}
