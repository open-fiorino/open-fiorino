import type { IconName } from '../../ui';
import type { OperationType, Wrapper } from '../investments/model';

/** A bank or a broker with the kinds of files the app reads; from `imports/sources`. */
export interface FileSource {
  id: string;
  name: string;
  /** In place of the first letters of the name. */
  icon?: IconName;
  kinds: {
    /** Sent back as `adapter`. */
    id: string;
    /** Where the file goes. */
    target: 'broker' | 'bank' | 'loan';
    name: string;
    brings: string;
    steps: string[];
    accept: string;
    /** Checked on a real file. */
    verified: boolean;
    hint?: string;
  }[];
}

export interface ImportResult {
  needs?: undefined;
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string;
  dateTo: string;
  counts: Record<string, number>;
  warnings: string[];
}

/** What saving the file would do. */
export interface ImportPreview extends ImportResult {
  kindName: string;
  match: number | null;
  accounts: { id: number; name: string; wrapper: Wrapper; confirmed: boolean }[];
  rows: {
    time: string;
    type: OperationType;
    redemption?: boolean;
    name: string | null;
    quantity: number | null;
    amount: number;
  }[];
  /** Operations in the file; `rows` are the newest of them. */
  count: number;
  currency: string;
  broker: string;
  unrecognized: { source: string; text: string }[];
  unrecognizedCount: number;
}

/** The app does not know the file: which kind it is, or which columns hold what. */
export interface Question {
  needs: 'adapter' | 'mapping';
  message: string;
  candidates: { id: string; name: string }[];
  grid: string[][];
}

export interface Mapping {
  headerRows: number;
  date: number;
  type: number;
  amount: number;
  symbol?: number;
  quantity?: number;
  price?: number;
  comment?: number;
}
