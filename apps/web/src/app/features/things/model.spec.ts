import { describe, expect, it } from 'vitest';
import { estimateText, heldTotal, KINDS, ownerText, type Thing } from './model';

const thing = (change: Partial<Thing> = {}): Thing => ({
  id: 1,
  kind: 'home',
  name: 'Mieszkanie na Woli',
  level: 'full',
  value: 650_000,
  estimate: null,
  soldOn: null,
  canChange: true,
  full: {
    owner: 2,
    ownerName: 'Ola',
    boughtOn: '2020-05-10',
    price: 500_000,
    loanId: null,
    loanName: null,
    values: [],
  },
  ...change,
});

describe('things', () => {
  it('offers the three kinds in order', () => {
    expect(KINDS.map((k) => k.value)).toEqual(['home', 'car', 'other']);
    expect(KINDS[0]!.label).toBe('Dom lub mieszkanie');
  });

  it('marks an estimate with its source and quarter', () => {
    expect(estimateText('2026-Q2')).toBe('szacunek z indeksu Eurostatu, 2. kwartał 2026');
  });

  it('names the owner, the whole household, or nobody when the thing is seen by its value', () => {
    expect(ownerText(thing())).toBe('Ola');
    expect(ownerText(thing({ full: { ...thing().full!, owner: null, ownerName: null } }))).toBe('Wspólne');
    expect(ownerText(thing({ full: { ...thing().full!, ownerName: null } }))).toBe('');
    expect(ownerText(thing({ level: 'balance', full: null }))).toBe('');
  });

  it('adds up what is held today and skips what was sold', () => {
    expect(heldTotal([thing(), thing({ value: 0.1 }), thing({ value: 0.2 }), thing({ value: null })])).toBe(
      650_000.3,
    );
    expect(heldTotal([])).toBe(0);
  });
});
