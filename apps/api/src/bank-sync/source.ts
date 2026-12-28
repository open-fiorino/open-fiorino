/** What went wrong, for the person to act on; the words of a provider or a bank never go further than this. */
export const FAULTS = [
  /** The consent ended, was withdrawn or closed: the person has to give it again. */
  'expired',
  /** The bank allows no more fetches for now. */
  'limit',
  'bank',
  'offline',
  /** The key or the id of the application is not accepted. */
  'key',
  /** The application at the provider waits to be activated. */
  'inactive',
  'returnAddress',
  /** None of the person's accounts is allowed in the application. */
  'noAccounts',
  /** The person said no at the bank, or the way back came too late. */
  'refused',
  /** The person may no longer add transactions to the account. */
  'noAccess',
  'provider',
] as const;
export type Fault = (typeof FAULTS)[number];

export class BankSyncError extends Error {
  /** `code`: what the provider called it, for the log. */
  constructor(
    readonly fault: Fault,
    readonly code: string = fault,
  ) {
    super(`${fault}: ${code}`);
  }
}

/** The person's own application at the provider. */
export interface Credentials {
  appId: string;
  /** PEM; it signs questions here and never leaves the server. */
  privateKey: string;
}

export interface BankName {
  name: string;
  country: string;
}
export interface BankChoice extends BankName {
  /** The longest consent the bank gives, in seconds. */
  maxConsent: number;
}

export interface SourceAccount {
  /** The same with every consent. */
  hash: string;
  /** Other hashes the account is known by. */
  hashes: string[];
  /** Fetches the account in this session; null when the bank does not let it. */
  uid: string | null;
  number: string;
  name: string;
  currency: string;
  kind: string;
}

export interface Session {
  id: string;
  validUntil: string;
  accounts: SourceAccount[];
}

/** A transaction as the provider gives it; only what the app reads. Every field may be missing. */
export interface SourceTransaction {
  entry_reference?: string | null;
  transaction_amount?: { currency?: string | null; amount?: string | null } | null;
  credit_debit_indicator?: string | null;
  status?: string | null;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  creditor_account?: AccountId | null;
  debtor_account?: AccountId | null;
  remittance_information?: (string | null)[] | null;
  bank_transaction_code?: { description?: string | null } | null;
  note?: string | null;
}
export interface AccountId {
  iban?: string | null;
  other?: { identification?: string | null } | null;
}

export interface SourceBalance {
  balance_type?: string | null;
  balance_amount?: { currency?: string | null; amount?: string | null } | null;
  reference_date?: string | null;
}

/** What the person's browser said, sent on only when the person asks for the fetch themselves. */
export type Present = Record<string, string>;

/** Where bank data comes from: read only. Every method fails with `BankSyncError` alone. */
export abstract class BankSource {
  /** Refuses a key that does not work, an application not active yet or without the return address. */
  abstract check(who: Credentials, returnTo: string): Promise<void>;
  abstract banks(who: Credentials, country: string): Promise<BankChoice[]>;
  /** The page of the bank where the person agrees; it sends them to `returnTo` with `state`. */
  abstract start(
    who: Credentials,
    bank: BankChoice,
    trip: { returnTo: string; state: string; language: string },
  ): Promise<string>;
  /** Opens the session with the code the person brought back. */
  abstract open(who: Credentials, code: string): Promise<Session>;
  abstract close(who: Credentials, session: string): Promise<void>;
  /** From `from`; without it the longest history the bank gives. */
  abstract transactions(
    who: Credentials,
    uid: string,
    from: string | null,
    present?: Present,
  ): Promise<SourceTransaction[]>;
  abstract balances(who: Credentials, uid: string, present?: Present): Promise<SourceBalance[]>;
}
