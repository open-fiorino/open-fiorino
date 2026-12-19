const MB = 1024 * 1024;

/** `1 operację`, `3 operacje`, `5 operacji`. */
export function plural(n: number, one: string, few: string, many: string): string {
  const tens = n % 100;
  const word = n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14) ? few : many;
  return `${n} ${word}`;
}

export const LIMITS = {
  maxMessageBytes: 25 * MB,
  maxAttachmentBytes: 10 * MB,
  maxAttachments: 10,
  pdfReadMs: 15_000,
  pdfMemoryBytes: 256 * MB,
};

/** How far back the first check of a new mailbox looks. */
export const FIRST_CHECK_DAYS = 31;
/** Messages handled in one check; the rest wait for the next one. */
export const BATCH = 50;

export type FileKind = 'csv' | 'mt940' | 'xlsx' | 'pdf';
export type MessageStatus =
  'imported' | 'duplicate' | 'password' | 'unrecognized' | 'skipped' | 'rejected' | 'failed';
export type FileStatus = 'imported' | 'duplicate' | 'password' | 'unrecognized' | 'failed';

export interface FileOutcome {
  name: string;
  kind: FileKind;
  status: FileStatus;
  detail: string;
}

/** The kind of an attachment by its name, then by its type; null for anything else (images, signatures). */
export function fileKind(name: string, type: string): FileKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (ext === 'csv') return 'csv';
  if (['sta', 'mt940', '940', 'txt'].includes(ext)) return 'mt940';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'pdf') return 'pdf';
  if (type === 'text/csv') return 'csv';
  if (type === 'application/pdf') return 'pdf';
  if (type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  return null;
}

/** Addresses and domains, lower case, without a leading `@`, each once. */
export function normalizeSenders(list: string[]): string[] {
  return [...new Set(list.map((s) => s.trim().toLowerCase().replace(/^@/, '')).filter(Boolean))];
}

/** `jan@xtb.com` passes for `jan@xtb.com`, `xtb.com` and `mail.xtb.com` for `xtb.com`. */
export function senderMatches(sender: string, entry: string): boolean {
  const s = sender.trim().toLowerCase();
  const e = entry.trim().toLowerCase().replace(/^@/, '');
  if (!s || !e) return false;
  if (e.includes('@')) return s === e;
  const domain = s.slice(s.lastIndexOf('@') + 1);
  return domain === e || domain.endsWith(`.${e}`);
}

export const senderAllowed = (sender: string, allowed: string[]) =>
  allowed.some((e) => senderMatches(sender, e));

/** Why a message is refused before its body is fetched, or null. */
export function screenHead(sender: string, size: number, allowed: string[]): string | null {
  if (!senderAllowed(sender, allowed)) return 'Nadawca spoza listy dozwolonych. Mail nie został otwarty.';
  if (size > LIMITS.maxMessageBytes) {
    return `Mail ma więcej niż ${LIMITS.maxMessageBytes / MB} MB. Wgraj załącznik ręcznie.`;
  }
  return null;
}

/** Why the files of a message are refused as a whole, or null. */
export function screenFiles(files: { name: string; size: number }[]): string | null {
  if (files.length > LIMITS.maxAttachments) {
    return `Mail ma ${files.length} plików, a odbieramy najwyżej ${LIMITS.maxAttachments}. Wgraj je ręcznie.`;
  }
  const big = files.find((f) => f.size > LIMITS.maxAttachmentBytes);
  if (big) return `Plik ${big.name} ma więcej niż ${LIMITS.maxAttachmentBytes / MB} MB. Wgraj go ręcznie.`;
  return null;
}

const ORDER: FileStatus[] = ['password', 'unrecognized', 'failed', 'imported', 'duplicate'];

/** One state for a message from the states of its files; the reason lists each file. */
export function summarize(files: FileOutcome[], ignored: number): { status: MessageStatus; reason: string } {
  if (!files.length) {
    return {
      status: 'skipped',
      reason: ignored ? 'Bez plików CSV, MT940, XLSX ani PDF, pominięty.' : 'Bez załączników, pominięty.',
    };
  }
  const status = ORDER.find((s) => files.some((f) => f.status === s))!;
  return { status, reason: files.map((f) => f.detail).join(' ') };
}

export function importedDetail(name: string, added: number, dup: number): FileOutcome['detail'] {
  if (!added) return `${name}: wszystkie operacje już były.`;
  const text = `${name}: dopisano ${plural(added, 'operację', 'operacje', 'operacji')}.`;
  return dup ? `${text.slice(0, -1)}, ${dup} już było.` : text;
}
