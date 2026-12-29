import { describe, expect, it } from 'vitest';
import {
  categoryRows,
  flowBars,
  growthBars,
  loanBars,
  monthRange,
  type Report,
  skippedText,
  tabOf,
  tabsOf,
  TABS,
} from './model';

describe('flowBars', () => {
  it('keeps months without statements empty and hatches the month in progress', () => {
    const bars = flowBars([
      {
        month: '2026-01',
        income: null,
        expenses: null,
        saved: null,
        share: null,
        inProgress: false,
        complete: false,
      },
      {
        month: '2026-12',
        income: 1000,
        expenses: 800,
        saved: 200,
        share: 0.2,
        inProgress: true,
        complete: false,
      },
    ]);
    expect(bars[0]).toMatchObject({ label: 'sty', value: null, part: null, pending: false });
    expect(bars[1]).toMatchObject({
      label: 'gru',
      name: 'grudzień 2026',
      value: 1000,
      part: 800,
      pending: true,
    });
  });
});

describe('growthBars', () => {
  const net = {
    saved: 44100,
    gains: -2400,
    quarters: [
      { date: '2025-12-31', total: 195800 },
      { date: '2026-12-19', total: 237500 },
    ],
  } as Report['net'];

  it('floats the parts of the growth between the start and the end', () => {
    const bars = growthBars(net, '2026-12-19');
    expect(bars.map((b) => [b.value, b.base ?? 0])).toEqual([
      [195800, 0],
      [44100, 195800],
      [-2400, 239900],
      [237500, 0],
    ]);
    expect(bars[2].text).toBe('−2,4 tys.');
    expect(bars[0].name).toBe('Stan na 31\u00a0gru\u00a02025');
  });

  it('has no bars without a start', () => {
    expect(growthBars({ ...net, saved: null }, '2026-12-19')).toEqual([]);
  });
});

describe('loanBars', () => {
  it('shows interest inside the paid installments and hatches a year still going on', () => {
    const bars = loanBars(
      [
        { year: 2025, count: 12, paid: 31800, interest: 25000, principal: 6800, overpayment: 0 },
        { year: 2026, count: 11, paid: 29150, interest: 22000, principal: 7150, overpayment: 5000 },
      ],
      2026,
      true,
    );
    expect(bars.map((b) => [b.label, b.part, b.pending])).toEqual([
      ['2025', 25000, false],
      ['2026', 22000, true],
    ]);
  });
});

describe('categoryRows', () => {
  it('writes the change with its sign and nothing without a year to compare', () => {
    const rows = categoryRows([
      { id: 1, name: 'Restauracje', average: 411, previous: 346, change: 0.1879, current: 100, color: 2 },
      { id: 2, name: 'Podróże', average: 1330, previous: null, change: null, current: 0, color: null },
    ]);
    expect(rows[0]).toMatchObject({ note: '+19%', color: 'var(--env-2)' });
    expect(rows[1]).not.toHaveProperty('color');
    expect(rows[1]).toMatchObject({ previous: null, note: '' });
  });
});

describe('texts', () => {
  it('names a range of months', () => {
    expect(monthRange('2026-01', '2026-11')).toBe('styczeń–listopad');
    expect(monthRange('2026-03', '2026-03')).toBe('marzec');
  });

  it('says what the report leaves out', () => {
    expect(skippedText({ balanceOnly: 0, otherCurrency: 0, noBalance: 0, noRate: 0, duplicates: 0 })).toBe(
      '',
    );
    expect(skippedText({ balanceOnly: 2, otherCurrency: 1, noBalance: 0, noRate: 0, duplicates: 0 })).toBe(
      'Raport pomija konta i kredyty widziane tylko jako saldo (2), konta w innej walucie bez kursu NBP w sumie oszczędności (1).',
    );
    expect(skippedText({ balanceOnly: 0, otherCurrency: 0, noBalance: 0, noRate: 3, duplicates: 0 })).toBe(
      'Raport pomija transakcje bez kursu NBP we wpływach i wydatkach (3).',
    );
    expect(skippedText({ balanceOnly: 0, otherCurrency: 0, noBalance: 0, noRate: 0, duplicates: 2 })).toBe(
      'Raport pomija możliwe duplikaty, o których jeszcze nie zdecydowano (2).',
    );
  });
});

describe('tabsOf', () => {
  it('keeps every tab with a budget', () => {
    expect(tabsOf(true)).toEqual(TABS);
  });

  it('leaves the categories out without a budget', () => {
    expect(tabsOf(false).map((t) => t.value)).toEqual(['flow', 'wealth', 'loans', 'year']);
  });
});

describe('tabOf', () => {
  it('opens the tab of the address when the household has it', () => {
    expect(tabOf('categories', true)).toBe('categories');
    expect(tabOf('flow', false)).toBe('flow');
  });

  it('opens the wealth for a tab it lacks or does not know', () => {
    expect(tabOf('categories', false)).toBe('wealth');
    expect(tabOf('', true)).toBe('wealth');
  });
});
