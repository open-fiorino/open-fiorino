import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RawFile } from '../imports/adapters/adapter.js';
import { readFile } from '../imports/adapters/integration.js';
import { payoutsOf } from './costs.js';
import { schedule } from './engine.js';
import { readHistory } from './history.js';

const EXAMPLE = join(import.meta.dirname, '../../../../integrations/loan-history/examples/history.csv');
const read = (text: string | Buffer) => readHistory(readFile(new RawFile('h.csv', Buffer.from(text))));

describe('readHistory', () => {
  const h = read(readFileSync(EXAMPLE))!;
  it('turns the list of a bank into tranches and installments, the oldest first', () => {
    expect(h.payouts).toEqual([
      { date: '2026-03-20', amount: 120_000 },
      { date: '2026-06-02', amount: 80_000 },
    ]);
    expect(h.costs).toEqual([
      { kind: 'other', amount: 5_000, way: 'added', date: '2026-01-28', until: null },
    ]);
    expect(h.installments[0]).toEqual({ date: '2026-02-10', payment: 10, principal: 0, balance: 5_000 });
    expect(h.installments[6]).toMatchObject({ payment: 2_363.54, principal: 1_338.54 });
    expect(h.installments).toHaveLength(7);
    expect(h.unrecognized).toEqual([]);
  });
  it('agrees with the schedule counted from the contract', () => {
    const rows = schedule({
      amount: 205_000,
      firstDue: '2026-02-10',
      months: 120,
      rate: 6,
      kind: 'equal',
      grace: 6,
      dayCount: '30/360',
      workingDays: true,
      payouts: payoutsOf(h),
    });
    expect(rows.slice(0, 7).map((r) => ({ date: r.date, payment: r.payment }))).toEqual(
      h.installments.map(({ date, payment }) => ({ date, payment })),
    );
  });
  it('keeps rows it does not know and refuses other files', () => {
    const odd = read(
      'Data księgowania;Typ operacji;Wartość;Kapitał do spłaty\n10.02.2026;KOREKTA;1,00 PLN;5,00\n11.02.2026;SPŁATA RATY;1,00 PLN;4,00\n',
    )!;
    expect(odd.unrecognized).toEqual([{ source: '2', text: '10.02.2026 KOREKTA 1,00 PLN' }]);
    expect(odd.installments[0]!.principal).toBeNull();
    expect(read('a;b\n1;2\n')).toBeNull();
    expect(read('Data księgowania;Typ operacji;Wartość;Kapitał do spłaty\n')).toBeNull();
  });
});
