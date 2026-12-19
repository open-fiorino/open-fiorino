import { describe, expect, it } from 'vitest';
import { asSeen, bindParams, blankHidden, exportPlan, type Link } from './plan.js';

const link = (table: string, column: string, parent: string): Link => ({ table, column, parent, key: 'id' });

describe('exportPlan', () => {
  it('starts from the person, the household and the accounts seen in full, without sessions', () => {
    const plan = exportPlan([
      link('loan_events', 'loan_id', 'loans'),
      link('loans', 'household_id', 'households'),
      link('loans', 'user_id', 'users'),
      link('sessions', 'user_id', 'users'),
      link('api_tokens', 'user_id', 'users'),
      link('prices', 'instrument_id', 'instruments'),
    ]);
    expect(plan.map((p) => p.table)).not.toContain('sessions');
    expect(plan.map((p) => p.table)).not.toContain('prices');
    expect(plan.map((p) => p.table)).not.toContain('users');
    expect(plan.find((p) => p.table === 'loans')?.where).toBe('t.id = ANY({loan}::bigint[])');
    expect(plan.find((p) => p.table === 'loan_events')?.where).toBe(
      '(t.loan_id IS NULL OR t.loan_id = ANY({loan}::bigint[]))',
    );
    expect(plan.find((p) => p.table === 'api_tokens')?.where).toBe(
      '(t.user_id IS NULL OR t.user_id = {user}::bigint)',
    );
  });

  it('takes a row only when every cascading parent is taken, also deeper than one level', () => {
    const plan = exportPlan([
      link('imports', 'household_id', 'households'),
      link('imports', 'bank_account_id', 'bank_accounts'),
      link('bank_tx', 'account_id', 'bank_accounts'),
      link('bank_tx', 'import_id', 'imports'),
    ]);
    expect(plan.find((p) => p.table === 'bank_tx')?.where).toBe(
      '(t.account_id IS NULL OR t.account_id = ANY({bank}::bigint[])) AND (t.import_id IS NULL OR ' +
        't.import_id IN (SELECT p0.id FROM imports p0 WHERE (p0.household_id IS NULL OR p0.household_id = {household}::bigint) ' +
        'AND (p0.bank_account_id IS NULL OR p0.bank_account_id = ANY({bank}::bigint[])) ' +
        'AND (p0.bank_account_id IS NOT NULL OR p0.broker_account_id IS NOT NULL OR p0.user_id = {user}::bigint))) ' +
        'AND NOT tx_hidden_from(t.id, {user}::bigint)',
    );
  });
});

describe('exportPlan for uploads', () => {
  it('keeps uploads without an account to their author', () => {
    const plan = exportPlan([link('imports', 'household_id', 'households')]);
    expect(plan.find((p) => p.table === 'imports')?.where).toBe(
      '(t.household_id IS NULL OR t.household_id = {household}::bigint) AND ' +
        '(t.bank_account_id IS NOT NULL OR t.broker_account_id IS NOT NULL OR t.user_id = {user}::bigint)',
    );
  });
});

describe('asSeen', () => {
  const tx = { id: 1, transfer: true, transfer_by: 'auto', transfer_account_id: 7 };

  it('keeps an own transfer whose other side the person sees', () => {
    expect(asSeen(tx, new Set([7]))).toBe(tx);
    expect(asSeen({ ...tx, transfer_account_id: null }, new Set())).toEqual({
      ...tx,
      transfer_account_id: null,
    });
  });

  it('turns a transfer to a hidden account into an ordinary row', () => {
    expect(asSeen(tx, new Set([3]))).toEqual({
      id: 1,
      transfer: false,
      transfer_by: null,
      transfer_account_id: null,
    });
  });
});

describe('bindParams', () => {
  it('numbers only the values a query uses, each once', () => {
    const values = { user: 1, household: 2, bank: [3], broker: [4], loan: [5] };
    expect(bindParams('a = {bank} OR b = {user} OR c = {bank}', values)).toEqual({
      sql: 'a = $1 OR b = $2 OR c = $1',
      params: [[3], 1],
    });
  });
});

describe('blankHidden', () => {
  const refs = [
    { table: 'loans', column: 'account_id', parent: 'bank_accounts' },
    { table: 'loans', column: 'envelope_id', parent: 'envelopes' },
    { table: 'businesses', column: 'account_id', parent: 'bank_accounts' },
  ];
  const loan = { id: 3, account_id: 7, envelope_id: 9 };

  it('blanks the id of an account the person does not see, in this table only', () => {
    expect(blankHidden('loans', loan, refs, { bank: new Set([8]) })).toEqual({ ...loan, account_id: null });
    expect(blankHidden('other', loan, refs, { bank: new Set() })).toBe(loan);
  });

  it('keeps ids the person sees, empty ones and links to other tables', () => {
    expect(blankHidden('loans', loan, refs, { bank: new Set([7]) })).toBe(loan);
    expect(blankHidden('loans', { ...loan, account_id: null }, refs, { bank: new Set() })).toEqual({
      ...loan,
      account_id: null,
    });
  });
});
