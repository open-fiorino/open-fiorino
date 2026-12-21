import type { Close, Dividend, Split } from './merge.js';
import { fromSource, type SourceId, toSource } from './symbols.js';

export interface Found {
  symbol: string;
  name: string;
  exchange: string;
}

/** Whose quotes these are; `gpw`: Catalyst, which has a source of its own whatever the setting says. */
export type QuotedBy = Exclude<SourceId, 'off'> | 'gpw';

export interface History {
  source: QuotedBy;
  currency: string;
  name: string | null;
  /** Share or fund; null when the source does not say. */
  kind?: 'stock' | 'fund' | 'bond' | null;
  /** Closes are percent of the nominal value, not money. */
  percent?: boolean;
  prices: Close[];
  /** Missing: not asked for this time. */
  splits?: Split[];
  /** For one of today's shares, in `currency`, by the first day without the right to it. */
  dividends?: Dividend[];
}

/** What is stored of a share, so that a source with a limit asks only for the rest. */
export interface Known {
  source: string | null;
  /** The day quotes were asked from. */
  from: string | null;
  last: Close | null;
  splits: Split[];
  currency: string | null;
  /** Splits and dividends have not been asked for lately. */
  eventsDue: boolean;
}

/** Nothing more may be asked until then: a limit is used up, or the source does not take the key. */
export class Rest extends Error {
  constructor(
    message: string,
    readonly until: number,
  ) {
    super(message);
  }
}

/** The source knows the share, but the plan of the key does not cover it. */
export class NotInPlan extends Error {}

/** Where daily closes come from. Closes must be adjusted for splits but not for dividends. */
export abstract class PriceSource {
  readonly id: SourceId = 'yahoo';
  /** What people call it. */
  readonly label: string = 'Yahoo Finance';
  /** Hours between two questions about one share. */
  readonly every: number = 6;
  /** Minutes before a share that failed is asked for again. */
  readonly retry: number = 15;

  /** null: the source does not know the symbol. `isin` helps sources that ask by it. */
  abstract history(
    symbol: string,
    from: string,
    isin?: string | null,
    known?: Known,
  ): Promise<History | null>;
  /** Finds instruments by name or ticker. */
  abstract search(query: string): Promise<Found[]>;

  /** How the source writes our symbol; null when it does not list that market. */
  symbolOf(ours: string): string | null {
    return toSource(this.id, ours);
  }

  /** Our symbol for one written the way of the source. */
  ourSymbolOf(theirs: string): string | null {
    return fromSource(this.id, theirs);
  }
}
