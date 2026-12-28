import { describe, expect, it } from 'vitest';
import type { Member } from '../common/access.js';
import { asSeen, bindParams, blankHidden, exportPlan, type Link } from './plan.js';

const link = (table: string, column: string, parent: string): Link => ({ table, column, parent, key: 'id' });

const adult: Member = { id: 1, householdId: 2, role: 'importer' };

describe('exportPlan', () => {
  it('starts from the person, the household and the accounts seen in full, without sessions', () => {
    const plan = exportPlan(
      [
        link('loan_events', 'loan_id', 'loans'),
        link('loans', 'household_id', 'households'),
        link('loans', 'user_id', 'users'),
        link('sessions', 'user_id', 'users'),
        link('api_tokens', 'user_id', 'users'),
        link('prices', 'instrument_id', 'instruments'),
      ],
      adult,
    );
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
    const plan = exportPlan(
      [
        link('imports', 'household_id', 'households'),
        link('imports', 'bank_account_id', 'bank_accounts'),
        link('bank_tx', 'account_id', 'bank_accounts'),
        link('bank_tx', 'import_id', 'imports'),
      ],
      adult,
    );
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
    const plan = exportPlan([link('imports', 'household_id', 'households')], adult);
    expect(plan.find((p) => p.table === 'imports')?.where).toBe(
      '(t.household_id IS NULL OR t.household_id = {household}::bigint) AND ' +
        '(t.bank_account_id IS NOT NULL OR t.broker_account_id IS NOT NULL OR t.user_id = {user}::bigint)',
    );
  });
});

describe('exportPlan for a child', () => {
  it('takes only envelopes made for them, with their plans', () => {
    const links = [
      link('envelopes', 'household_id', 'households'),
      link('envelope_plans', 'envelope_id', 'envelopes'),
      link('invites', 'household_id', 'households'),
    ];
    const plan = exportPlan(links, { ...adult, id: 7, role: 'child' });
    expect(plan.map((p) => p.table)).not.toContain('invites');
    for (const [table, row] of [
      ['envelopes', 't'],
      ['envelope_plans', 'p0'],
    ])
      expect(plan.find((p) => p.table === table)?.where).toContain(`${row}.user_id = 7`);
    expect(exportPlan(links, adult).find((p) => p.table === 'envelopes')?.where).not.toContain('user_id');
  });
});

describe('asSeen', () => {
  const tx = {
    id: 1,
    transfer: true,
    transfer_by: 'auto',
    transfer_account_id: 7,
    transfer_tx_id: 5,
    transfer_alone: true,
  };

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
      transfer_tx_id: null,
      transfer_alone: false,
    });
  });
});

describe('bindParams', () => {
  it('numbers only the values a query uses, each once', () => {
    const values = { user: 1, household: 2, bank: [3], broker: [4], loan: [5], thing: [6], deposit: [7] };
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
