import type { Checked } from '@openfiorino/integrations';
import type { BrokerId } from '../../investments/brokers.js';
import type { Unrecognized } from '@openfiorino/integrations';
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
  ops: ParsedOp[];
  warnings: string[];
  /** Rows nobody understood, for the preview. */
  unrecognized?: Unrecognized[];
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

/** What a kind of file is and how to get it, for the import screen. */
export interface KindInfo {
  id: string;
  name: string;
  /** What it brings, in one sentence. */
  brings: string;
  steps: string[];
  /** How to tell the right file. */
  looks: string;
}

/**
 * One kind of file of one broker. Saving, duplicates, undo and prices are shared; an adapter only
 * turns a file into operations. Most come from `integrations/`; how to add one: docs/integrations.md.
 */
export interface BrokerAdapter {
  /** `bossa:financial`. */
  id: string;
  /** `bossa`: saved with the operations and shared by the kinds of one broker. */
  integration: string;
  broker: BrokerId;
  /** With the broker, to tell files apart: "Bossa (DM BOŚ): Historia finansowa". */
  name: string;
  kind: KindInfo;
  /** Who read the layout from a real file and when; null: it follows public descriptions. */
  checked: Checked | null;
  /** File types offered in the picker, e.g. `.xlsx,.csv`. */
  accept: string;
  /** 0: not this format; 1: certainly this format. Must not throw. */
  detect(file: RawFile): number;
  /** Throws `BrokerFormatError` with a sentence for the user when the file cannot be read. */
  read(file: RawFile): BrokerFile;
}
