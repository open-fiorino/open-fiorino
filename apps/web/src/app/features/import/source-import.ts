import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { urlState } from '../../core/url-state';
import { Button, Card, FileDrop, Icon, Notice, Skeleton } from '../../ui';
import { BankImport } from './bank-import';
import { BankSync } from './bank-sync';
import type { BankSyncInfo } from './bank-sync-model';
import { BrokerImport } from './broker-import';
import type { FileSource } from './broker-model';
import { FileSteps, SourceTiles } from './file-sources';
import { type FileOutcome, ImportDone } from './import-done';
import { MailImport } from './mail-import';

const OTHER = 'other';
const MAIL = 'mail';
const CONNECT = 'connect';

/** What a saved file brought: operations of a broker, transactions of a bank or the history of a loan. */
export type Brought = 'broker' | 'bank' | 'loan';

/**
 * A file on its way into the app, in three steps: whose it is, how to get it and where to drop it, and whose account
 * it goes to. A bank and a broker are picked from one list. A file dropped at once is recognised.
 */
@Component({
  selector: 'app-source-import',
  imports: [
    TranslocoPipe,
    BankImport,
    BankSync,
    BrokerImport,
    Button,
    Card,
    FileDrop,
    FileSteps,
    Icon,
    ImportDone,
    MailImport,
    Notice,
    Skeleton,
    SourceTiles,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (links() && done(); as outcomes) {
      <app-import-done [outcomes]="outcomes" (again)="restart()" />
    } @else if (state().source !== connect) {
      <ol class="steps" [attr.aria-label]="'import.steps' | transloco">
        @for (s of steps; track s; let i = $index) {
          <li [class.on]="step() === i + 1" [attr.aria-current]="step() === i + 1 ? 'step' : null">
            {{ s }}
          </li>
        }
      </ol>
    }

    <app-broker-import (finished)="finish($event)" />
    <app-bank-import (finished)="finish($event)" />

    @if (step() !== 3 && !(links() && done())) {
      @for (f of failed(); track $index) {
        <ui-notice kind="error"
          ><strong>{{ f.file }}</strong
          ><br />{{ f.error }}</ui-notice
        >
      }
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (unknown(); as files) {
        <ui-card [heading]="'import.unknownFile' | transloco" [lead]="'import.unknownFileText' | transloco">
          <div class="row">
            <button uiButton="secondary" type="button" (click)="bank().send(files); unknown.set(null)">
              {{ 'import.isBank' | transloco }}
            </button>
            <button uiButton="secondary" type="button" (click)="broker().send(files); unknown.set(null)">
              {{ 'import.isBroker' | transloco }}
            </button>
            <button uiButton="link" type="button" (click)="unknown.set(null)">
              {{ 'common.cancel' | transloco }}
            </button>
          </div>
        </ui-card>
      } @else if (state().source === connect) {
        <button uiButton="link" type="button" class="back wraps" (click)="open('')">
          <ui-icon name="left" [size]="16" />{{ 'import.allSources' | transloco }}
        </button>
        <app-bank-sync (imported)="imported.emit('bank')" />
      } @else if (state().source === mail) {
        <button uiButton="link" type="button" class="back wraps" (click)="open('')">
          <ui-icon name="left" [size]="16" />{{ 'import.allSources' | transloco }}
        </button>
        <app-mail-import (imported)="imported.emit('bank')" />
      } @else if (source(); as s) {
        <app-file-steps [source]="s" [busy]="busy()" (files)="send($event)" (back)="open('')" />
      } @else {
        <ui-card [heading]="'import.whereFrom' | transloco">
          @if (tiles(); as t) {
            <app-source-tiles [sources]="t" (pick)="open($event)" />
          } @else {
            <ui-skeleton [block]="280" />
          }
          <ui-file-drop
            [heading]="'import.dropAny' | transloco"
            [accept]="accept()"
            [multiple]="true"
            [busy]="busy()"
            (files)="recognise($event)"
          />
        </ui-card>
      }
    }
  `,
  styles: `
    .steps {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .steps li {
      padding-top: 10px;
      border-top: 4px solid var(--line);
    }
    .steps li.on {
      border-top-color: var(--accent);
      color: var(--text);
      font-weight: 500;
    }
    .back {
      align-self: flex-start;
    }
    /* Nothing on its way: no gap in the column. */
    app-broker-import:empty,
    app-bank-import:empty {
      display: none;
    }
  `,
})
export class SourceImport {
  private readonly api = inject(Api);
  /** Ends with a screen that leads to what was added; the first run goes there by itself. */
  readonly links = input(true);
  readonly imported = output<Brought>();
  private readonly outcomes = signal<FileOutcome[]>([]);
  /** The files are in, at least one of them; the screen then says only that. */
  readonly done = computed(() => (this.outcomes().some((o) => o.saved) ? this.outcomes() : null));
  /** None was saved: the reasons stand over the step the person is on. */
  protected readonly failed = computed(() => (this.done() ? [] : this.outcomes()));
  protected readonly broker = viewChild.required(BrokerImport);
  protected readonly bank = viewChild.required(BankImport);

  protected readonly mail = MAIL;
  protected readonly connect = CONNECT;
  protected readonly steps = [tr('import.step1'), tr('import.step2'), tr('import.step3')];
  protected readonly state = urlState({ source: '' }, { push: ['source'] });
  private readonly list = get<FileSource[]>(() => ({ url: 'imports/sources' }));
  protected readonly sources = computed(() => this.list.value() ?? []);
  /** Any file with a table: the person points at its columns. */
  private readonly other: FileSource = {
    id: OTHER,
    name: tr('import.otherFile'),
    icon: 'file',
    kinds: [
      {
        id: '',
        target: 'bank',
        name: tr('import.otherBankKind'),
        brings: tr('import.otherBankBrings'),
        steps: [tr('import.bankStep1'), tr('import.bankStep2'), tr('import.bankStep3')],
        accept: '.csv,.txt,.sta,.mt940,.940',
        looks: '',
        checked: null,
        any: true,
      },
      {
        id: '',
        target: 'broker',
        name: tr('import.otherKind'),
        brings: tr('import.otherBrings'),
        steps: [tr('import.otherStep1'), tr('import.otherStep2'), tr('import.otherStep3')],
        accept: '.csv,.xlsx',
        looks: '',
        checked: null,
        any: true,
      },
    ],
  };
  private readonly connecting = get<BankSyncInfo>(() => ({ url: 'bank-sync' }));
  /** Null until it is known what there is to pick and what works on this server, so no tile changes its place. */
  protected readonly tiles = computed<FileSource[] | null>(() => {
    const here = [this.list, this.connecting].every((r) => r.value() || r.error());
    if (!here) return null;
    const info = this.connecting.value();
    const recommended = !!info?.recommended;
    const connect: FileSource = {
      id: CONNECT,
      name: tr('bankSync.heading'),
      icon: 'bank',
      kinds: [],
      recommended,
    };
    return [
      ...(recommended ? [connect] : []),
      ...this.sources(),
      ...(recommended ? [] : [connect]),
      { id: MAIL, name: tr('import.fromMail'), icon: 'mail', kinds: [] },
      this.other,
    ];
  });
  protected readonly source = computed(() =>
    [...this.sources(), this.other].find((s) => s.id === this.state().source),
  );
  protected readonly accept = computed(() => {
    const kinds = [...this.sources(), this.other].flatMap((s) => s.kinds);
    return [...new Set(kinds.flatMap((k) => k.accept.split(',')))].join(',');
  });

  protected readonly reading = signal(false);
  protected readonly busy = computed(() => this.reading() || this.broker().busy() || this.bank().busy());
  protected readonly error = signal('');
  /** Files neither a bank nor a broker of ours writes. */
  protected readonly unknown = signal<File[] | null>(null);
  protected readonly step = computed(() => {
    if (this.broker().active() || this.bank().active()) return 3;
    return this.state().source ? 2 : 1;
  });

  protected finish(outcomes: FileOutcome[]) {
    this.outcomes.set(outcomes);
    const saved = outcomes.findLast((o) => o.saved)?.saved;
    if (!saved) return;
    this.imported.emit(saved.kind);
    scrollTo({ top: 0 });
  }

  /** Another file: from the first step again. */
  protected restart() {
    this.open('');
  }

  protected open(source: string) {
    this.outcomes.set([]);
    this.error.set('');
    this.unknown.set(null);
    this.state.set({ source });
  }

  protected async send(f: { files: File[]; kind: string; target: string }) {
    this.error.set('');
    this.outcomes.set([]);
    if (f.target === 'broker') await this.broker().send(f.files, f.kind);
    else await this.bank().send(f.files);
  }

  /** Files dropped before a bank or a broker was picked: the first says where all of them go. */
  protected async recognise(files: File[]) {
    const [first] = files;
    if (!first) return;
    this.outcomes.set([]);
    this.error.set('');
    this.reading.set(true);
    let target: 'bank' | 'broker' | null = null;
    try {
      target = (await this.api.upload<{ target: 'bank' | 'broker' | null }>('imports/recognise', first))
        .target;
    } catch (e) {
      this.reading.set(false);
      return this.error.set(errorText(e));
    }
    this.reading.set(false);
    if (target === 'bank') await this.bank().send(files);
    else if (target === 'broker') await this.broker().send(files);
    else this.unknown.set(files);
  }
}
