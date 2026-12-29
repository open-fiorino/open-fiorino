import { tr } from '../../core/i18n';
import type { IconName } from '../../ui';
import type { OperationType, Wrapper } from '../investments/model';

/** A bank or a broker with the kinds of files the app reads; from `imports/sources`. */
export interface FileSource {
  id: string;
  name: string;
  /** In place of the first letters of the name. */
  icon?: IconName;
  /** The way to start with, said on its tile. */
  recommended?: boolean;
  kinds: {
    /** Sent back as `adapter`. */
    id: string;
    /** Where the file goes. */
    target: 'broker' | 'bank' | 'loan';
    name: string;
    brings: string;
    steps: string[];
    accept: string;
    /** How to tell the right file; empty for any file. */
    looks: string;
    /** Who read the layout from a real file and when; null: it is known from descriptions only. */
    checked: { by: 'us' | 'others'; month: string } | null;
    /** Any layout: the person points at the columns, so there is nothing to check. */
    any?: boolean;
    hint?: string;
  }[];
}

export interface ImportResult {
  needs?: undefined;
  accountId: number;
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

const FORMATS: Record<string, string> = {
  csv: 'CSV',
  xlsx: 'Excel',
  xml: 'XML',
  mhtml: 'HTML',
  mht: 'HTML',
  html: 'HTML',
  htm: 'HTML',
  txt: 'MT940',
  sta: 'MT940',
  mt940: 'MT940',
  '940': 'MT940',
};
/** `Excel, CSV` of `.xlsx,.csv`. */
export const formats = (accept: string): string =>
  [...new Set(accept.split(',').map((x) => FORMATS[x.replace('.', '')] ?? x))].join(', ');

const TARGETS = {
  bank: tr('import.targetBank'),
  loan: tr('import.targetLoan'),
  broker: tr('import.targetBroker'),
};
/** `konto, kredyt · CSV`: what the app reads from a bank or a broker, in short. */
export function supported(s: FileSource): string {
  const what = [...new Set(s.kinds.map((k) => TARGETS[k.target]))].join(', ');
  return what && `${what} · ${formats(s.kinds.map((k) => k.accept).join(','))}`;
}
