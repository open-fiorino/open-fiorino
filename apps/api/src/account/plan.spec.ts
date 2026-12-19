import { describe, expect, it } from 'vitest';
import { bindParams, exportPlan, type Link } from './plan.js';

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
        'AND (p0.bank_account_id IS NULL OR p0.bank_account_id = ANY({bank}::bigint[])))) ' +
        'AND NOT tx_hidden_from(t.id, {user}::bigint)',
    );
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
