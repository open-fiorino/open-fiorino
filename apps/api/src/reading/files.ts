import {
  type ColumnMapping,
  parseStatements,
  previewGrid,
  type Statement,
  StatementFormatError,
} from '../bank/parsers/index.js';
import {
  type BrokerAdapter,
  type BrokerFile,
  BrokerFormatError,
  RawFile,
} from '../imports/adapters/adapter.js';
import { adaptersById, ADAPTERS, detect } from '../imports/adapters/index.js';
import { type BrokerMapping, brokerGrid, parseMapped } from '../imports/adapters/mapped.js';
import { recognise } from '../imports/sources.js';
import { inLanguage, type Language, problem, type TextKey, tr } from '../i18n/texts.js';
import { brokerOf } from '../investments/brokers.js';
import { type LoanHistory, loanIn } from '../loans/history.js';
import { checkFile, FileError } from './file-limits.js';

export interface SentFile {
  name: string;
  data: Uint8Array;
}

/** The file was not read: the person has to pick the adapter or point at the columns. */
export interface ImportQuestion {
  needs: 'adapter' | 'mapping';
  message: string;
  candidates: { id: string; name: string }[];
  grid: string[][];
}

export interface BrokerRead {
  file: BrokerFile;
  /** Null for a file read by the columns the person pointed at. */
  adapter: { integration: string; broker: string; kindName: string } | null;
}

const fail = (code: TextKey): never => {
  const p = problem(code);
  throw new FileError(p.message, p.code);
};

/**
 * Reads a brokerage file with the adapter that recognises it, or asks: which adapter, when two fit equally; which
 * columns, when none does.
 */
function broker(
  sent: SentFile,
  o: { adapter?: string; mapping?: BrokerMapping },
): BrokerRead | ImportQuestion {
  const file = new RawFile(sent.name, sent.data);
  try {
    if (o.mapping) return { file: parseMapped(file, o.mapping), adapter: null };
    const among = o.adapter ? adaptersById(o.adapter) : ADAPTERS;
    if (!among.length) throw new BrokerFormatError(tr('imports.unknownFormat'));
    const found = detect(file, among);
    if (!found.length && o.adapter) throw new BrokerFormatError(notOf(file, among));
    if (!found.length) return question(file, 'mapping');
    if (found.length > 1 && found[1]!.score >= found[0]!.score - 0.1)
      return question(
        file,
        'adapter',
        found.map((f) => f.adapter),
      );
    const { adapter } = found[0]!;
    const { integration, kind } = adapter;
    return {
      file: adapter.read(file),
      adapter: { integration, broker: adapter.broker, kindName: kind.name },
    };
  } catch (e) {
    if (e instanceof BrokerFormatError) throw new FileError(e.message);
    return fail('imports.unreadable');
  }
}

/** A file of another broker than the one picked, named when it is known. */
function notOf(file: RawFile, among: readonly BrokerAdapter[]): string {
  const other = detect(file)[0]?.adapter;
  const name = brokerOf(among[0]!.broker).name;
  return other
    ? tr('imports.otherBroker', { name, other: other.name })
    : tr('imports.notThisFile', { name: among[0]!.name, steps: among[0]!.kind.steps.join(' ') });
}

function question(
  file: RawFile,
  needs: ImportQuestion['needs'],
  candidates: BrokerAdapter[] = [],
): ImportQuestion {
  let grid: string[][] = [];
  try {
    grid = brokerGrid(file);
  } catch {
    // An unreadable file still gets the question; the grid stays empty.
  }
  return {
    needs,
    message: needs === 'adapter' ? tr('imports.severalFormats') : tr('imports.layoutUnknown'),
    candidates: candidates.map((a) => ({ id: a.id, name: a.name })),
    grid,
  };
}

export type BankRead =
  | { statements: Statement[] }
  /** The history of a loan, looked for only when `loans` asks. */
  | { loan: LoanHistory }
  /** An unknown layout with its top rows, or null when columns cannot be pointed at. */
  | { grid: string[][] | null };

function bank({ name, data }: SentFile, o: { mapping?: ColumnMapping; loans?: boolean }): BankRead {
  const loan = o.loans && !o.mapping ? loanIn({ name, data }) : null;
  if (loan) return { loan };
  try {
    return { statements: parseStatements(data, o.mapping) };
  } catch (e) {
    if (!(e instanceof StatementFormatError)) return fail('bank.unreadable');
    if (!e.unknownLayout || o.mapping) throw new FileError(e.message);
    return { grid: data[0] === 0x50 && data[1] === 0x4b ? null : previewGrid(data) };
  }
}

/** What can be asked about a file; each runs in a process of its own (`readSent`). */
const TASKS = { broker, bank, loan: loanIn, recognise };
export type Task = keyof typeof TASKS;
type Asked<T extends Task> = Parameters<(typeof TASKS)[T]>;
export type Options<T extends Task> = Asked<T> extends [unknown, infer O] ? O : undefined;
export type Read<T extends Task> = ReturnType<(typeof TASKS)[T]>;

export interface Job<T extends Task = Task> {
  task: T;
  file: SentFile;
  options?: Options<T>;
  /** A process of its own does not share the language of the request. */
  language?: Language;
}
export type Answer<T extends Task = Task> = { read: Read<T> } | { error: { message: string; code?: string } };

/** Checks the size of a file and answers the task; a file that cannot be read is an answer too. */
export function answer<T extends Task>(job: Job<T>): Answer<T> {
  return inLanguage(job.language ?? 'pl', () => {
    try {
      checkFile(job.file.data);
      const run = TASKS[job.task] as (file: SentFile, options: unknown) => Read<T>;
      return { read: run(job.file, job.options ?? {}) };
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      return { error: { message: e.message, ...(e.code ? { code: e.code } : {}) } };
    }
  });
}
