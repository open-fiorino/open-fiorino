/**
 * What an integration is and what its parsers give back. The whole format is plain JSON; docs/integrations.md
 * explains it with examples.
 */

export type Cell = string | number | null;
/** Sheets of a workbook by name; a text file is one sheet named `csv`. */
export type Sheets = Record<string, Cell[][]>;

/** A file already read by the app. A parser never touches the disk, the network or the database. */
export interface ReadFile {
  name: string;
  sheets: Sheets;
}

/** Something more or less on the account: money of a currency, or units of an asset. */
export type Change = { currency: string; amount: number } | { asset: string; amount: number };

export type OperationType =
  | 'buy'
  | 'sell'
  /** Bonds paid back by the issuer; the number of bonds may be missing. */
  | 'redemption'
  | 'dividend'
  | 'interest'
  | 'tax'
  | 'fee'
  | 'deposit'
  | 'withdrawal'
  /** One currency for another. */
  | 'exchange'
  /** Of a bank account. */
  | 'income'
  | 'expense'
  /** Of a loan: money given to the borrower, and money paid back. */
  | 'payout'
  | 'installment'
  /** The result of a derivative. */
  | 'cfd'
  /** Recognised as an operation, but of a kind the format does not name. */
  | 'other';

export interface Operation {
  type: OperationType;
  /** `2026-03-02T09:15:00` as the broker writes it, or `2026-03-02` when the file has only days. */
  date: string;
  /** What changed, with a sign. Their sum over all operations is the state of the account. */
  changes: Change[];
  /** The asset it is about when no units changed hands, e.g. the share that paid a dividend. */
  about?: string;
  /** Of one unit, in `priceCurrency` or, without it, in the currency the asset is quoted in. */
  price?: number;
  priceCurrency?: string;
  /** Part of the money in `changes` that went to the broker. */
  fee?: number;
  /** Part that was withheld as tax. */
  tax?: number;
  /** Always the same for the same row, so a second upload adds nothing. */
  ref: string;
  /** Where in the file: the number of the row, after the name of the sheet when there are several. */
  source: string;
  /** Kind of the operation in the words of the file. */
  label: string;
  description?: string;
  /** The description earlier versions gave this row, so a bank account still finds the row saved then. */
  formerly?: string;
  /** What is left on the account after it, when the file says. */
  balance?: number;
  /** Key of `accounts` when the file holds several. */
  on?: string;
  /** Who is on the other side, on a bank account. */
  party?: { name: string; account: string | null };
  /** Category the bank gave it, in its own words. */
  category?: string;
}

export interface Asset {
  /** In the words of the broker. */
  name: string | null;
  isin?: string | null;
  /** Ticker with the market, e.g. `CDR.PL`, when the file has it. */
  symbol?: string | null;
}

/** A state the file itself gives; the app compares it with the sum of the changes. */
export type Balance = { date: string | null } & Change;

/** A row the parser did not understand. */
export interface Unrecognized {
  source: string;
  text: string;
}

export interface Parsed {
  account: {
    /** As printed in the file. */
    number: string | null;
    /** Null when the file does not say. */
    currency: string | null;
  };
  /** Every account of a file that holds several, by the key used in `on`; `account` is then left empty. */
  accounts?: Record<string, { name: string; number: string | null; currency: string | null }>;
  /** Assets by the key used in `changes` and `about`. */
  assets: Record<string, Asset>;
  operations: Operation[];
  balances: Balance[];
  unrecognized: Unrecognized[];
  /** Rows left out on purpose, for the app to say so. */
  skipped?: Partial<Record<SkipReason, number>>;
}

/** Not booked yet, so it comes back later; refused or undone; the same row once more under another number. */
export type SkipReason = 'pending' | 'rejected' | 'repeated';

/** Who read the layout from a real file and when: us, or authors of other open projects. */
export interface Checked {
  by: 'us' | 'others';
  /** `2026-12`. */
  month: string;
}

/** One kind of file a broker or a bank gives. */
export interface FileKind {
  id: string;
  /** Where the file goes: to a brokerage account, a bank account or a loan. */
  target: 'broker' | 'bank' | 'loan';
  /** For the file picker: `['.csv']`. */
  accept: string[];
  /** Null while the layout follows descriptions only. */
  checked: Checked | null;
  /** From 0, surely not this file, to 1, surely this one. */
  detect(file: ReadFile): number;
  parse(file: ReadFile): Parsed;
}

/** Texts for the import screen, in `pl.json` and `en.json` of the integration. */
export interface KindTexts {
  name: string;
  /** What this file brings, in one sentence. */
  brings: string;
  /** Where to click to get it, step by step. */
  steps: string[];
  /** How to tell the right file: its first line or sheets, in the words of the file. */
  looks: string;
}

export interface Integration {
  id: string;
  /** Id of the broker in the app; empty for a bank. */
  broker: string;
  kinds: FileKind[];
  /** Categories a bank writes in its file, each with the nearest kind of the app's `companies.json`. */
  categories?: Record<string, string>;
  /** Every language of the app; a new integration brings all of them. */
  texts: Record<'pl' | 'en', IntegrationTexts>;
}

export interface IntegrationTexts {
  name: string;
  kinds: Record<string, KindTexts>;
}
