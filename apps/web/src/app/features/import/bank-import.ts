import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Field,
  FileDrop,
  Icon,
  MoneyPipe,
  Notice,
  Pill,
  plural,
  Table,
  UiInput,
} from '../../ui';
import type { BankAccount } from '../transactions/model';
import { type ColumnField, ColumnMap } from './column-map';
import type { History } from '../loans/read-history';
import type { FileSource } from './broker-model';
import { FileSteps, SourceTiles } from './file-sources';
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
type Ready = Extract<Preview, { count: number }>;
interface Result {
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
    FileDrop,
    FileSteps,
    FormsModule,
    LoanFile,
    SourceTiles,
    Icon,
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
  readonly imported = output();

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
  private readonly list = get<FileSource[]>(() => ({ url: 'bank/sources' }));
  protected readonly sources = computed(() => this.list.value() ?? []);
  protected readonly picked = signal<string | null>(null);
  protected readonly source = computed(() => this.sources().find((s) => s.id === this.picked()));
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
  protected readonly writable = computed(() => (this.accounts.value() ?? []).filter((a) => a.canChange));
  protected readonly accountId = signal<number | null>(null);
  protected readonly accountName = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly result = signal<Result | null>(null);
  protected readonly shown = computed(() => this.ready()?.rows.slice(0, SHOWN) ?? []);
  private usedMapping: Mapping | undefined;

  protected async pick(files: File[]) {
    this.file.set(files[0] ?? null);
    this.result.set(null);
    this.usedMapping = undefined;
    await this.load();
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
      this.result.set(await this.api.upload<Result>('bank/import', file, fields));
      this.preview.set(null);
      this.file.set(null);
      this.accounts.reload();
      this.imported.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }

  protected cancel() {
    this.preview.set(null);
    this.file.set(null);
    this.error.set('');
  }

  protected summary(r: Result): string {
    const added = tr('import.addedTransactions', { count: plural(r.rowsNew, 'common.transactionCount') });
    const dup = r.rowsDup ? tr('import.skippedDuplicates', { rowsDup: r.rowsDup }) : '';
    const own = r.transfers ? tr('import.ownTransfers', { transfers: r.transfers }) : '';
    return tr('import.bankResult', { added, dup, own, accountName: r.accountName });
  }

  protected count = (n: number) => plural(n, 'import.operationCount');
  protected last4 = (p: Ready) => (p.account ? ` …${p.account.slice(-4)}` : '');

  private async load(accountId?: number) {
    const file = this.file();
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const fields: Record<string, string> = {};
      if (this.usedMapping) fields['mapping'] = JSON.stringify(this.usedMapping);
      if (accountId) fields['accountId'] = String(accountId);
      const p = await this.api.upload<Preview>('bank/preview', file, fields);
      this.preview.set(p);
      if ('count' in p) {
        this.accountId.set(p.accountId);
        this.accountName.set(`${p.bankName}${this.last4(p)}`);
      }
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}
