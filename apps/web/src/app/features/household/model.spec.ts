import { describe, expect, it } from 'vitest';
import { type AccountLevels, inviteLink, type Level, seesLine } from './model';

const account = (levels: Record<number, Level>): AccountLevels => ({
  kind: 'bank',
  id: 1,
  name: 'Konto',
  owner: 1,
  currency: 'PLN',
  balance: 0,
  canChange: true,
  levels: Object.entries(levels).map(([userId, level]) => ({ userId: Number(userId), level, choices: [] })),
});

describe('seesLine', () => {
  it('says everything when all accounts are whole', () => {
    expect(seesLine([account({ 2: 'full' }), account({ 2: 'full' })], 2)).toBe('Wszystkie konta w całości');
  });

  it('counts each level with the right word', () => {
    const list = [account({ 2: 'full' }), account({ 2: 'balance' }), account({ 2: 'balance' })];
    expect(seesLine(list, 2)).toBe('1\u00a0konto w całości, 2\u00a0konta tylko saldo');
    expect(
      seesLine(Array.from({ length: 5 }, () => account({ 2: 'hidden' })).concat(account({ 2: 'full' })), 2),
    ).toBe('1\u00a0konto w całości, ukryte: 5');
  });

  it('handles no accounts and nothing seen', () => {
    expect(seesLine([], 2)).toBe('Jeszcze nie ma kont');
    expect(seesLine([account({ 2: 'hidden' })], 2)).toBe('Żadnego konta');
    expect(seesLine([account({ 2: 'full' }), account({ 3: 'full' })], 2)).toBe('1\u00a0konto w całości');
  });
});

describe('inviteLink', () => {
  it('puts the token into the invitation path', () => {
    expect(inviteLink('https://openfiorino.example.com', 'abc')).toBe(
      'https://openfiorino.example.com/invite/abc',
    );
  });
});
