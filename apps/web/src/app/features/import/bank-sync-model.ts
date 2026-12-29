import type { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { plural } from '../../ui';

export interface LinkedAccount {
  id: number;
  /** The last four digits of its number, or nothing. */
  ending: string;
  name: string;
  currency: string;
  kind: string;
  accountId: number | null;
  accountName: string | null;
  skipped: boolean;
  /** An account of the app with the same number. */
  proposed: number | null;
}
export interface Connection {
  id: number;
  bank: string;
  validUntil: string;
  expired: boolean;
  /** Fetches by itself every day. */
  automatic: boolean;
  fetchedAt: string | null;
  error: string | null;
  rowsNew: number;
  rowsDup: number;
  accounts: LinkedAccount[];
}
export interface BankSyncInfo {
  enabled: boolean;
  https: boolean;
  /** The way to start with: it can work on this server, and the person uses Saving. */
  recommended: boolean;
  returnTo: string;
  appId: string | null;
  connections: Connection[];
}
export interface Fetched {
  rowsNew: number;
  rowsDup: number;
  error: string | null;
}

/** `Konto osobiste …2874` */
export const nameOf = (a: LinkedAccount) =>
  [a.name || tr('bankSync.account'), a.ending && `…${a.ending}`].filter(Boolean).join(' ');

/** `mBank …2874`, or with the name when there is no number to tell accounts of one bank apart. */
export const newName = (bank: string, a: LinkedAccount) =>
  `${bank} ${a.ending ? `…${a.ending}` : a.name}`.trim().slice(0, 60);

/** What a fetch brought, in one line. */
export function broughtText(f: { rowsNew: number; rowsDup: number }): string {
  if (!f.rowsNew) return tr('bankSync.nothingNew');
  const fresh = tr('bankSync.added', { count: plural(f.rowsNew, 'import.operationCount') });
  return f.rowsDup ? `${fresh} ${tr('bankSync.known', { count: f.rowsDup })}` : fresh;
}

/** The id of the application is the name of the key file the provider gives. */
export const appIdOf = (file: string): string | null =>
  /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(file)?.[0].toLowerCase() ?? null;

/** Where an account of the bank goes: an account of the app, a new one, or nowhere. */
export type Goes = number | 'new' | 'skip';

/** What stands in the form first: the choice made before, the account with the same number, else a new one. */
export function firstChoice(a: LinkedAccount): Goes {
  if (a.accountId !== null) return a.accountId;
  // A loan has its own place in the app; its account at the bank is not one to spend from.
  if (a.skipped || a.kind === 'LOAN') return 'skip';
  return a.proposed ?? 'new';
}

export const waiting = (a: LinkedAccount) => a.accountId === null && !a.skipped;

/** Leaves for the bank, which sends the person back to `import/bank`. */
export async function goToBank(
  api: Pick<Api, 'post'>,
  bank: string,
  leave = (url: string) => location.assign(url),
) {
  leave((await api.post<{ url: string }>('bank-sync/start', { bank })).url);
}
