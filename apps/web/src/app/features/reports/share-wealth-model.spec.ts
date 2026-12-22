import { describe, expect, it } from 'vitest';
import { type WealthCardData, wealthView } from './share-wealth-model';

const nb = (s: string) => s.replace(/\s/g, ' ');
const months = (...xs: (number | null)[]) => [...xs, ...Array<null>(12 - xs.length).fill(null)];

const net: WealthCardData = {
  covers: 'own',
  more: false,
  year: 2026,
  kind: 'net',
  start: '2025-12-31',
  end: '2026-12-20',
  change: 0.186,
  months: months(0.012, 0.029, 0.186),
  invested: 0.62,
  perHundred: 31.2,
  loans: true,
  amounts: null,
};

describe('wealthView', () => {
  it('shows the change of the year, the parts and the loan for each 100 zł', () => {
    const v = wealthView(net, '2026-12-26')!;
    expect(v.frame.title).toBe('Mój majątek netto');
    expect(v.frame.lead).toBe('Zmiana w tym roku');
    expect(v.frame.number).toBe('+18,6%');
    expect(v.frame.note).toBe('oszczędności i inwestycje minus kredyty');
    expect(v.frame.facts.map(([k, x]) => [k, nb(x)])).toEqual([
      ['Inwestycje i oszczędności', '62% i 38%'],
      ['Kredyt na każde 100 zł', '31 zł'],
    ]);
    expect(v.bars.values).toEqual(net.months);
    expect(v.bars.axis!(0.1)).toBe('+10%');
    expect(v.bars.axis!(0.015)).toBe('+1,5%');
    expect(v.alt).toBe(
      'Mój majątek netto. Zmiana w tym roku: +18,6%, oszczędności i inwestycje minus kredyty.',
    );
    expect(v.count(0)).toBe('0,0%');
    expect(v.count(1)).toBe('+18,6%');
  });

  it('leaves the loan out without loans and names a past year', () => {
    const v = wealthView({ ...net, loans: false, perHundred: null }, '2027-01-02')!;
    expect(v.frame.lead).toBe('Zmiana w 2026');
    expect(v.frame.note).toBe('oszczędności i inwestycje');
    expect(v.frame.facts).toHaveLength(1);
  });

  it('counts from the first known day without history before the year', () => {
    expect(wealthView({ ...net, start: '2026-03-31' }, '2026-12-26')!.frame.lead).toBe('Zmiana od 31 marca');
  });

  it('shows a fall below zero with a minus', () => {
    expect(wealthView({ ...net, change: -1.3 }, '2026-12-26')!.frame.number).toBe('−130,0%');
  });

  it('shows the loans gone while net wealth is below zero, with amounts on demand', () => {
    const loan: WealthCardData = {
      ...net,
      kind: 'loan',
      change: 0.052,
      invested: null,
      perHundred: null,
      amounts: { change: 15_600, months: months(1_300, 2_600), base: 300_000, total: 0, debt: 284_400 },
    };
    const v = wealthView(loan, '2026-12-26')!;
    expect(v.frame.lead).toBe('Ubyło kredytu w tym roku');
    expect(nb(v.frame.number)).toBe('15 600 zł');
    expect(nb(v.frame.note!)).toBe('z 300 000 zł do spłaty na początku');
    expect(v.frame.facts.map(([k, x]) => [k, nb(x)])).toEqual([
      ['Oszczędności i inwestycje', '0 zł'],
      ['Kredyt', '284 400 zł'],
    ]);
    expect(v.bars.values).toEqual(loan.amounts!.months);
    expect(nb(v.bars.axis!(0))).toBe('0 zł');
    expect(nb(v.bars.axis!(5_000))).toBe('+5 000');
    expect(nb(v.count(0.5))).toBe('1 300 zł');
    const pct = wealthView({ ...loan, amounts: null }, '2026-12-26')!;
    expect(pct.frame.number).toBe('5,2%');
    expect(pct.frame.note).toBe('z tego, co było do spłaty na początku');
    expect(pct.frame.facts).toEqual([]);
  });

  it('has no card when nothing makes sense', () => {
    expect(wealthView({ ...net, kind: null, change: null, start: null }, '2026-12-26')).toBeNull();
  });
});
