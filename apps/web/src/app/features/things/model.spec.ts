import { describe, expect, it } from 'vitest';
import {
  estimateText,
  heldTotal,
  KINDS,
  nearbyValue,
  ownerText,
  placeOf,
  placeText,
  type Thing,
} from './model';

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

describe('the place of a flat', () => {
  it('reads latitude and longitude as maps copy them', () => {
    expect(placeOf('52.2297, 21.0122')).toEqual({ lat: 52.2297, lon: 21.0122 });
    expect(placeOf(' 52,2297, 21,0122 ')).toEqual({ lat: 52.2297, lon: 21.0122 });
    expect(placeOf('52,2297;21,0122')).toEqual({ lat: 52.2297, lon: 21.0122 });
    expect(placeOf('52.2297 21.0122')).toEqual({ lat: 52.2297, lon: 21.0122 });
    expect(placeOf('52.2297° N, 21.0122° E')).toEqual({ lat: 52.2297, lon: 21.0122 });
    expect(placeOf('52, 21')).toEqual({ lat: 52, lon: 21 });
  });

  it('refuses anything else', () => {
    for (const text of ['', 'Warszawa, Marszałkowska 1', '52.2297', '-52.2, 21.0', '52.2, 21.0, 3'])
      expect(placeOf(text)).toBeNull();
  });

  it('writes a point back with five decimals', () => {
    expect(placeText(52.229712, 21.0122)).toBe('52.22971, 21.01220');
  });

  it('values a flat at the middle price, rounded to a thousand', () => {
    expect(nearbyValue(12_345, 55)).toBe(679_000);
  });
});
