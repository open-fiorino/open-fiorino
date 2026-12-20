import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Field,
  MoneyPipe,
  Notice,
  Pill,
  plural,
  Skeleton,
  Table,
  UiInput,
} from '../../ui';
import type { BankAccount } from '../transactions/model';
import { type ColumnField, ColumnMap } from './column-map';
import type { History } from '../loans/read-history';
import { LoanFile } from './loan-file';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

interface Mapping {
  headerRows: number;
  date: number;
  amount: number;
  description: number;
  counterparty?: number;
  balance?: number;
  dateFormat: 'YMD' | 'DMY';
  decimal: ',' | '.';
}
interface PreviewRow {
  date: string;
  amount: number;
  description: string;
  counterparty: string;
  duplicate: boolean;
  category: string | null;
}
type Preview =
  | { needsMapping: true; grid: string[][] }
  | { needsMapping: false; loan: History }
  | {
      needsMapping: false;
      bankName: string;
      /** Accounts in the file, and the name for a new one. */
      parts: number;
      name: string;
      account: string | null;
      currency: string;
      accountId: number | null;
      dateFrom: string;
      dateTo: string;
      count: number;
      duplicates: number;
      closingBalance: { amount: number; date: string } | null;
      warnings: string[];
      rows: PreviewRow[];
    };
interface Result {
  file: string;
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  transfers: number;
  warnings: string[];
}

const SHOWN = 8;

/** Bank statement: recognize, preview, pick the account, save. */
@Component({
  selector: 'app-bank-import',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    ColumnMap,
    DayPipe,
    Details,
    Field,
    Skeleton,
    FormsModule,
    LoanFile,
    MoneyPipe,
    Notice,
    Pill,
    RouterLink,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bank-import.html',
  styles: `
    .narrow {
      max-width: 380px;
    }
  `,
})
export class BankImport {
  private readonly api = inject(Api);
  readonly links = input(true);
  /** After all files are done, when at least one was saved. */
  readonly imported = output<'bank' | 'loan'>();
  /** A file is being read or waits for an answer. */
  readonly active = computed(() => !!this.file());
  private queue: File[] = [];
  private ok = false;

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly ready = computed(() => {
    const p = this.preview();
    if (!p || !('count' in p)) return null;
    if (this.accountId() !== null) return p;
    return { ...p, duplicates: 0, rows: p.rows.map((r) => ({ ...r, duplicate: false })) };
  });
  protected readonly loan = computed(() => {
    const p = this.preview();
    return p && 'loan' in p ? p.loan : null;
  });
  protected readonly grid = computed(() => {
    const p = this.preview();
    return p?.needsMapping ? p.grid : null;
  });
  protected readonly fields: ColumnField<keyof Mapping>[] = [
    { key: 'date', label: tr('import.dateColumn') },
    { key: 'amount', label: tr('import.amountColumn') },
    { key: 'description', label: tr('import.descriptionColumn') },
    { key: 'counterparty', label: tr('import.counterparty'), optional: true },
    { key: 'balance', label: tr('import.balanceAfter'), optional: true },
  ];
  protected readonly mapping = signal<Mapping>({
    headerRows: 1,
    date: 0,
    amount: 1,
    description: 2,
    dateFormat: 'YMD',
    decimal: ',',
  });
  protected readonly accounts = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly writable = computed(() => (this.accounts.value() ?? []).filter((a) => a.canUpload));
  protected readonly accountId = signal<number | null>(null);
  protected readonly accountName = signal('');
  readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly results = signal<Result[]>([]);
  protected readonly failed = signal<{ file: string; error: string }[]>([]);
  protected readonly shown = computed(() => this.ready()?.rows.slice(0, SHOWN) ?? []);
  private usedMapping: Mapping | undefined;
  /** Which account of the file, from 0: one file may hold several. */
  protected readonly part = signal(0);

  /** Takes statements one after another. */
  async send(files: File[]) {
    this.results.set([]);
    this.failed.set([]);
    this.ok = false;
    this.queue = [...files];
    await this.next();
  }

  /** The next account of the file, the next file of the drop, or the end. */
  protected async next() {
    const p = this.preview();
    const more = !!p && 'count' in p && this.part() + 1 < p.parts;
    this.preview.set(null);
    this.error.set('');
    if (more) this.part.update((n) => n + 1);
    else {
      this.part.set(0);
      this.usedMapping = undefined;
      this.file.set(this.queue.shift() ?? null);
    }
    if (this.file()) await this.load();
    else if (this.ok) this.imported.emit('bank');
  }

  /** Leaves the file with all its accounts. */
  protected async cancel() {
    this.preview.set(null);
    await this.next();
  }

  protected async applyMapping() {
    this.usedMapping = this.mapping();
    await this.load();
  }

  protected async chooseAccount(id: number | null) {
    this.accountId.set(id);
    if (id !== null) await this.load(id);
  }

  protected setMap<K extends keyof Mapping>(key: K, value: Mapping[K] | null) {
    this.mapping.update((m) => ({ ...m, [key]: value ?? undefined }));
  }

  protected async save() {
    const file = this.file();
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const fields: Record<string, string> = {};
      if (this.accountId()) fields['accountId'] = String(this.accountId());
      else if (this.accountName().trim()) fields['accountName'] = this.accountName().trim();
      if (this.usedMapping) fields['mapping'] = JSON.stringify(this.usedMapping);
      if (this.part()) fields['part'] = String(this.part());
      const result = await this.api.upload<Omit<Result, 'file'>>('bank/import', file, fields);
      this.results.update((r) => [...r, { ...result, file: file.name }]);
      this.ok = true;
      this.accounts.reload();
      await this.next();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }

  protected summary(r: Result): string {
    const added = tr('import.addedTransactions', { count: plural(r.rowsNew, 'common.transactionCount') });
    const dup = r.rowsDup ? tr('import.skippedDuplicates', { rowsDup: r.rowsDup }) : '';
    const own = r.transfers ? tr('import.ownTransfers', { transfers: r.transfers }) : '';
    return tr('import.bankResult', { added, dup, own, accountName: r.accountName });
  }

  protected count = (n: number) => plural(n, 'import.operationCount');

  private async load(accountId?: number) {
    const file = this.file();
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const fields: Record<string, string> = {};
      if (this.usedMapping) fields['mapping'] = JSON.stringify(this.usedMapping);
      if (accountId) fields['accountId'] = String(accountId);
      if (this.part()) fields['part'] = String(this.part());
      const p = await this.api.upload<Preview>('bank/preview', file, fields);
      this.preview.set(p);
      if ('count' in p) {
        this.accountId.set(p.accountId);
        this.accountName.set(p.name);
      }
    } catch (e) {
      if (this.preview()) this.error.set(errorText(e));
      else {
        // Nothing to answer about a file that cannot be read.
        this.failed.update((f) => [...f, { file: file.name, error: errorText(e) }]);
        this.file.set(null);
      }
    }
    this.busy.set(false);
    if (!this.file()) await this.next();
  }
}
