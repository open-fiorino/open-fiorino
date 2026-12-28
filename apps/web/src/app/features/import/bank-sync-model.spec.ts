import { describe, expect, it } from 'vitest';
import {
  appIdOf,
  broughtText,
  firstChoice,
  goToBank,
  type LinkedAccount,
  nameOf,
  newName,
  waiting,
} from './bank-sync-model';

const account = (more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  id: 1,
  ending: '2874',
  name: 'Konto osobiste',
  currency: 'PLN',
  kind: 'CACC',
  accountId: null,
  accountName: null,
  skipped: false,
  proposed: null,
  ...more,
});

describe('an account of the bank', () => {
  it('has a name also without one from the bank or a number', () => {
    expect(nameOf(account())).toBe('Konto osobiste …2874');
    expect(nameOf(account({ name: '', ending: '' }))).toBe('Konto');
  });

  it('gives a new account a name that tells it from others of the bank', () => {
    expect(newName('mBank', account())).toBe('mBank …2874');
    expect(newName('mBank', account({ ending: '' }))).toBe('mBank Konto osobiste');
  });

  it('goes where it went, else to the one with its number, else to a new one', () => {
    expect(firstChoice(account({ accountId: 7, proposed: 5 }))).toBe(7);
    expect(firstChoice(account({ proposed: 5 }))).toBe(5);
    expect(firstChoice(account())).toBe('new');
    expect(firstChoice(account({ skipped: true }))).toBe('skip');
    expect(firstChoice(account({ kind: 'LOAN' }))).toBe('skip');
  });

  it('waits until something was chosen for it', () => {
    expect([account(), account({ skipped: true }), account({ accountId: 7 })].map(waiting)).toEqual([
      true,
      false,
      false,
    ]);
  });
});

it('a fetch says what it added and what was there', () => {
  // A number keeps to its word with a space that does not break.
  const text = (f: { rowsNew: number; rowsDup: number }) => broughtText(f).replace(/\s/g, ' ');
  expect(text({ rowsNew: 0, rowsDup: 9 })).toBe('Nic nowego.');
  expect(text({ rowsNew: 1, rowsDup: 0 })).toBe('Dodane: 1 operacja.');
  expect(text({ rowsNew: 5, rowsDup: 9 })).toBe('Dodane: 5 operacji. Już były: 9.');
});

it('the id of the application is read from the name of the key file', () => {
  expect(appIdOf('1A2B3C4D-1111-4222-8333-444455556666 (1).pem')).toBe(
    '1a2b3c4d-1111-4222-8333-444455556666',
  );
  expect(appIdOf('klucz.pem')).toBeNull();
});

it('leaves for the address the server gives', async () => {
  const left: string[] = [];
  const post = (url: string, body: unknown) =>
    Promise.resolve({ url: `${url} ${JSON.stringify(body)}` } as never);
  await goToBank({ post }, 'Bank', (url) => left.push(url));
  expect(left).toEqual(['bank-sync/start {"bank":"Bank"}']);
});
