import { describe, expect, it } from 'vitest';
import { exportPlan, type Link } from './plan.js';

const link = (table: string, column: string, parent: string): Link => ({ table, column, parent, key: 'id' });

describe('exportPlan', () => {
  it('takes tables owned by the user and their children, but not sessions', () => {
    const plan = exportPlan([
      link('loan_events', 'loan_id', 'loans'),
      link('loans', 'user_id', 'users'),
      link('sessions', 'user_id', 'users'),
      link('prices', 'instrument_id', 'instruments'),
    ]);
    expect(plan).toEqual([
      { table: 'loans', where: 't.user_id = $1' },
      { table: 'loan_events', where: 't.loan_id IN (SELECT p0.id FROM loans p0 WHERE p0.user_id = $1)' },
    ]);
  });

  it('prefers the direct link to the user and goes deeper than one level', () => {
    const plan = exportPlan([
      link('c', 'b_id', 'b'),
      link('b', 'a_id', 'a'),
      link('b', 'user_id', 'users'),
      link('a', 'user_id', 'users'),
      link('d', 'c_id', 'c'),
    ]);
    expect(plan.find((p) => p.table === 'b')?.where).toBe('t.user_id = $1');
    expect(plan.find((p) => p.table === 'd')?.where).toBe(
      't.c_id IN (SELECT p0.id FROM c p0 WHERE p0.b_id IN (SELECT p1.id FROM b p1 WHERE p1.user_id = $1))',
    );
  });
});
