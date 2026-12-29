import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Features } from '../../core/features';
import {
  Button,
  Card,
  DayPipe,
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
import { BalanceForm } from '../accounts/account-dialogs';
import { Destination } from '../transactions/destination';
import type { CategoryLook } from '../transactions/look';
import { type ColumnField, ColumnMap } from './column-map';
import type { History } from '../loans/read-history';
import type { FileOutcome } from './import-done';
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
  look: CategoryLook | null;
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
  accountId: number;
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string;
  dateTo: string;
  /** The account has no balance yet, and the person may give one. */
  needsBalance: boolean;
  warnings: string[];
}

const SHOWN = 8;

/** Bank statement: recognize, preview, pick the account, save. */
@Component({
  selector: 'app-bank-import',
  imports: [
    BalanceForm,
    Destination,
    TranslocoPipe,
    Button,
    Card,
    ColumnMap,
    DayPipe,
    Field,
    Skeleton,
    FormsModule,
    LoanFile,
    MoneyPipe,
    Notice,
    Pill,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bank-import.html',
  styles: `
    .narrow {
      max-width: 380px;
    }
    .to {
      margin-top: 4px;
      color: var(--text);
    }
    .why {
      max-width: 62ch;
      margin: 0;
    }
  `,
})
export class BankImport {
  private readonly api = inject(Api);
  /** Without a budget the preview shows no categories; the rules still give them on saving. */
  protected readonly budgeting = inject(Features).budgeting;
  /** After all files are done: what came of each. */
  readonly finished = output<FileOutcome[]>();
  /** A file is being read or waits for an answer. */
  readonly active = computed(() => !!this.file() || !!this.asking());
  private queue: File[] = [];
  private outcomes: FileOutcome[] = [];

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
  protected readonly shown = computed(() => this.ready()?.rows.slice(0, SHOWN) ?? []);
  private usedMapping: Mapping | undefined;
  /** Which account of the file, from 0: one file may hold several. */
  protected readonly part = signal(0);
  /** A saved account without a balance, asked for one before the next account or file. */
  protected readonly asking = signal<(Result & { file: string }) | null>(null);

  /** Takes statements one after another. */
  async send(files: File[]) {
    this.outcomes = [];
    this.queue = [...files];
    await this.next();
  }

  /** The next account of the file, the next file of the drop, or the end. */
  protected async next() {
    this.asking.set(null);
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
    else if (this.outcomes.length) this.finished.emit(this.outcomes);
  }

  protected async loanSaved(saved: NonNullable<FileOutcome['saved']>) {
    this.outcomes.push({ file: this.file()!.name, saved });
    await this.cancel();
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
      const result = await this.api.upload<Result>('bank/import', file, fields);
      this.outcomes.push({ file: file.name, saved: { kind: 'bank', ...result } });
      this.accounts.reload();
      if (result.needsBalance) this.asking.set({ ...result, file: file.name });
      else await this.next();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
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
        this.outcomes.push({ file: file.name, error: errorText(e) });
        this.file.set(null);
      }
    }
    this.busy.set(false);
    if (!this.file()) await this.next();
  }
}
