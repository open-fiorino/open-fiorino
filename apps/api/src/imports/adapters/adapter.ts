import type { AccountType, BrokerId } from '../../investments/brokers.js';
import { readSheets, type Sheets } from '../sheets.js';

export type OpType =
  'buy' | 'sell' | 'dividend' | 'tax' | 'fee' | 'interest' | 'deposit' | 'withdrawal' | 'cfd' | 'other';

export interface ParsedOp {
  /** Stable for the same row of the same account, so a second upload adds nothing. */
  externalId: string;
  type: OpType;
  rawType: string;
  /** Broker's wall clock, `YYYY-MM-DDTHH:MM:SS`. */
  time: string;
  /** With the market suffix, e.g. `CDR.PL`, `AAPL.US`. */
  symbol: string | null;
  name: string | null;
  /** Set when `symbol` is made from a name, so the import can look up the real ticker. */
  isin?: string | null;
  quantity: number | null;
  price: number | null;
  /** Currency of `price` when the file says it; otherwise it is taken to be the instrument's. */
  priceCurrency?: string | null;
  /** In the account currency, signed: negative leaves the account. */
  amount: number;
  comment: string;
  /**
   * The row gives only a day, and the same trade may come from another export of the broker with its
   * time; that one is then kept.
   */
  dayOnly?: boolean;
  /** One amount for bonds paid back with their last interest; the import splits it. */
  redemption?: boolean;
}

/** What an adapter read from one file. */
export interface BrokerFile {
  /** Account number printed in the file; null sends the file to the person's fallback account. */
  account: string | null;
  currency: string;
  currencyGuessed: boolean;
  wrapper: AccountType | null;
  ops: ParsedOp[];
  warnings: string[];
}

/** A file the adapter recognised but could not read; the message says what to do. */
export class BrokerFormatError extends Error {}

/** An uploaded file; the parsed forms are made once, on first use. */
export class RawFile {
  private sheetsCache?: Sheets;
  private textCache?: string;

  constructor(
    readonly name: string,
    readonly data: Uint8Array,
  ) {}

  /** Workbook sheets, or one sheet for a CSV or HTML file. Throws on a file that is none of them. */
  sheets(): Sheets {
    return (this.sheetsCache ??= readSheets(this.data));
  }

  /** Text of a text file: UTF-8, or Windows-1250 when it is not valid UTF-8. */
  text(): string {
    if (this.textCache === undefined) {
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(this.data);
      } catch {
        text = new TextDecoder('windows-1250').decode(this.data);
      }
      this.textCache = text.replace(/^﻿/, '');
    }
    return this.textCache;
  }
}

/**
 * One file format of one broker. Saving, duplicates, undo and prices are shared; an adapter only
 * turns a file into operations. How to add one: docs/brokers.md.
 */
export interface BrokerAdapter {
  id: string;
  broker: BrokerId;
  /** Shown in the app, e.g. "Historia rachunku (CSV)". */
  name: string;
  /** False while the layout comes from public descriptions, not from a real file. */
  verified: boolean;
  /** Where to get the file, one or two sentences for the import screen. */
  hint: string;
  /** File types offered in the picker, e.g. `.xlsx,.csv`. */
  accept: string;
  /** 0: not this format; 1: certainly this format. Must not throw. */
  detect(file: RawFile): number;
  /** Throws `BrokerFormatError` with a sentence for the user when the file cannot be read. */
  read(file: RawFile): BrokerFile;
  /** Trade confirmation from a PDF text, when the broker sends them by mail; null: not this layout. */
  confirmation?(text: string): BrokerFile | null;
}
